import { NextRequest, NextResponse } from "next/server";

type ExplorerSource = "lichess" | "masters";

type ExplorerStatus =
  | "ok"
  | "not_configured"
  | "unauthorized"
  | "rate_limited"
  | "unavailable";

interface ExplorerOpening {
  eco: string;
  name: string;
}

interface ExplorerTotals {
  white: number;
  draws: number;
  black: number;
  games: number;
}

interface ExplorerMove {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  games: number;
  sharePercent: number;
}

interface ExplorerResponseBody {
  status: ExplorerStatus;
  opening: ExplorerOpening | null;
  total: ExplorerTotals;
  moves: ExplorerMove[];
}

interface LichessExplorerMoveRaw {
  uci?: unknown;
  san?: unknown;
  white?: unknown;
  draws?: unknown;
  black?: unknown;
}

interface LichessExplorerRaw {
  white?: unknown;
  draws?: unknown;
  black?: unknown;
  opening?: { eco?: unknown; name?: unknown } | null;
  moves?: unknown;
}

interface CacheEntry {
  expiresAt: number;
  payload: ExplorerResponseBody;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 300;
const UPSTREAM_TIMEOUT_MS = 8000;

const explorerCache = new Map<string, CacheEntry>();

const EMPTY_TOTAL: ExplorerTotals = { white: 0, draws: 0, black: 0, games: 0 };

function emptyResponse(status: ExplorerStatus): ExplorerResponseBody {
  return { status, opening: null, total: { ...EMPTY_TOTAL }, moves: [] };
}

function toNonNegInt(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

function getCached(key: string): ExplorerResponseBody | null {
  const entry = explorerCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    explorerCache.delete(key);
    return null;
  }
  // Refresh insertion order for simple LRU eviction.
  explorerCache.delete(key);
  explorerCache.set(key, entry);
  return entry.payload;
}

function setCached(key: string, payload: ExplorerResponseBody): void {
  if (explorerCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = explorerCache.keys().next().value;
    if (oldestKey !== undefined) {
      explorerCache.delete(oldestKey);
    }
  }
  explorerCache.set(key, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    payload,
  });
}

function isValidSource(value: string): value is ExplorerSource {
  return value === "lichess" || value === "masters";
}

function isReasonableFen(fen: string): boolean {
  if (!fen || fen.length > 120) return false;
  const parts = fen.trim().split(/\s+/);
  return parts.length >= 4 && parts.length <= 6;
}

function normalizeResponse(raw: LichessExplorerRaw): ExplorerResponseBody {
  const rawMoves = Array.isArray(raw.moves)
    ? (raw.moves as LichessExplorerMoveRaw[])
    : [];

  const parsedMoves: Omit<ExplorerMove, "sharePercent">[] = [];
  let sumWhite = 0;
  let sumDraws = 0;
  let sumBlack = 0;

  for (const item of rawMoves) {
    if (typeof item.uci !== "string" || typeof item.san !== "string") continue;
    const white = toNonNegInt(item.white);
    const draws = toNonNegInt(item.draws);
    const black = toNonNegInt(item.black);
    const games = white + draws + black;
    sumWhite += white;
    sumDraws += draws;
    sumBlack += black;
    parsedMoves.push({ uci: item.uci, san: item.san, white, draws, black, games });
  }

  const totalWhite =
    typeof raw.white === "number" ? toNonNegInt(raw.white) : sumWhite;
  const totalDraws =
    typeof raw.draws === "number" ? toNonNegInt(raw.draws) : sumDraws;
  const totalBlack =
    typeof raw.black === "number" ? toNonNegInt(raw.black) : sumBlack;
  const totalGames = totalWhite + totalDraws + totalBlack;

  const moves: ExplorerMove[] = parsedMoves
    .map((m) => ({
      ...m,
      sharePercent:
        totalGames > 0 ? Math.round((m.games / totalGames) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.games - a.games);

  const opening: ExplorerOpening | null =
    raw.opening &&
    typeof raw.opening === "object" &&
    typeof raw.opening.eco === "string" &&
    typeof raw.opening.name === "string"
      ? { eco: raw.opening.eco, name: raw.opening.name }
      : null;

  return {
    status: "ok",
    opening,
    total: {
      white: totalWhite,
      draws: totalDraws,
      black: totalBlack,
      games: totalGames,
    },
    moves,
  };
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const fen = (searchParams.get("fen") ?? "").trim();
  const sourceParam = (searchParams.get("source") ?? "lichess").trim();

  if (!isValidSource(sourceParam)) {
    return NextResponse.json(
      { error: "Invalid source. Expected 'lichess' or 'masters'." },
      { status: 400 },
    );
  }

  if (!isReasonableFen(fen)) {
    return NextResponse.json({ error: "Invalid FEN." }, { status: 400 });
  }

  const token = process.env.LICHESS_API_TOKEN?.trim();
  if (!token) {
    return NextResponse.json(emptyResponse("not_configured"), { status: 200 });
  }

  const cacheKey = `${sourceParam}:${fen}`;
  const cached = getCached(cacheKey);
  if (cached) {
    return NextResponse.json(cached, {
      status: 200,
      headers: { "Cache-Control": "private, max-age=60" },
    });
  }

  const upstreamUrl = new URL(
    sourceParam === "masters"
      ? "https://explorer.lichess.ovh/masters"
      : "https://explorer.lichess.ovh/lichess",
  );
  if (sourceParam === "lichess") {
    upstreamUrl.searchParams.set("variant", "standard");
  }
  upstreamUrl.searchParams.set("moves", "12");
  upstreamUrl.searchParams.set("topGames", "0");
  if (sourceParam === "lichess") {
    upstreamUrl.searchParams.set("recentGames", "0");
  }
  upstreamUrl.searchParams.set("fen", fen);

  try {
    const res = await fetch(upstreamUrl.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      cache: "no-store",
    });

    if (res.status === 401 || res.status === 403) {
      return NextResponse.json(emptyResponse("unauthorized"), { status: 200 });
    }
    if (res.status === 429) {
      return NextResponse.json(emptyResponse("rate_limited"), { status: 200 });
    }
    if (!res.ok) {
      return NextResponse.json(emptyResponse("unavailable"), { status: 200 });
    }

    const raw = (await res.json()) as LichessExplorerRaw;
    const payload = normalizeResponse(raw);
    setCached(cacheKey, payload);

    return NextResponse.json(payload, {
      status: 200,
      headers: { "Cache-Control": "private, max-age=60" },
    });
  } catch {
    return NextResponse.json(emptyResponse("unavailable"), { status: 200 });
  }
}
