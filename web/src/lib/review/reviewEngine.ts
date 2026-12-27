import { Chess } from "chess.js";
import {
  canQueryTablebase,
  fetchTablebase,
  type TablebaseCategory,
  type TablebaseResult,
} from "@/lib/chess/tablebase";
import { loadOpeningBook, lookupOpening } from "@/lib/review/openingBook";
import { buildFactualCallouts } from "@/lib/review/pvFacts";
import { buildReviewGameSignature } from "@/lib/review/reviewCache";
import {
  assignGamePhases,
  classifyMove,
  computeAcpl,
  computeGameAccuracy,
  computeGapOver2ndWinPct,
  computeMoveAccuracy,
  computeMoverCpLoss,
  evalToMoverWinPct,
  evalToWinPctWhite,
  hasUniqueForcedMate,
  isMateAgainstMover,
  isMateForMover,
  isObjectiveNonPawnSacrifice,
  isTrivialRecaptureOrFreeCapture,
  normalizeToWhiteEval,
} from "@/lib/review/scoring";
import {
  CLASSIFICATION_ORDER,
  REVIEW_PRESET_CONFIG,
  REVIEW_PRESET_NODES,
  type DeepPositionResult,
  type EnginePvLine,
  type EvaluatedPosition,
  type GamePhase,
  type GameReviewResult,
  type MoveClassification,
  type NormalizedEval,
  type PhaseAccuracy,
  type RetryEvalResult,
  type ReviewPreset,
  type ReviewProgress,
  type ReviewedMove,
} from "@/lib/review/types";

const WORKER_SCRIPT_URL = "/stockfish/stockfish-19-lite-single.js";
const INIT_TIMEOUT_MS = 12_000;
const READY_TIMEOUT_MS = 10_000;
const TABLEBASE_TIMEOUT_MS = 4_000;
const MAX_PV_PLIES_REVIEW = 8;
const MAX_PV_PLIES_DEEP = 10;
const BOOK_MAX_PLY = 24;
const WORKER_HASH_MB = 16;
const RETRY_EVAL_NODES = 150_000;
const RETRY_ACCEPT_DELTA_WIN_PCT = 3;

function getReviewPoolSize(): number {
  const cores =
    typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 2 : 2;
  return Math.min(3, Math.max(1, Math.floor(cores / 2)));
}

function createAbortError(): Error {
  const err = new Error("Game review aborted");
  err.name = "AbortError";
  return err;
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

function uciListToSan(
  startFen: string,
  pvUci: string[],
  maxPlies: number,
): string[] {
  const result: string[] = [];
  let chess: Chess;
  try {
    chess = new Chess(startFen);
  } catch {
    return [];
  }

  for (const uci of pvUci.slice(0, maxPlies)) {
    if (uci.length < 4) break;
    try {
      const move = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined,
      });
      if (!move) break;
      result.push(move.san);
    } catch {
      break;
    }
  }
  return result;
}

function getTerminalEvaluation(fen: string): EvaluatedPosition | null {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }

  const legal = chess.moves({ verbose: true });
  if (legal.length > 0) return null;

  const sideToMove = chess.turn();
  const evalInfo: NormalizedEval = chess.isCheckmate()
    ? { whiteMate: 0, matedSide: sideToMove }
    : { whiteCp: 0 };

  return {
    fen,
    eval: evalInfo,
    winPctWhite: evalToWinPctWhite(evalInfo),
    depth: 0,
    nodes: 0,
    bestLineUci: [],
    bestLineSan: [],
    source: "terminal",
  };
}

function tablebaseToEval(
  category: TablebaseCategory,
  dtm: number | null,
  fen: string,
): NormalizedEval {
  const sideToMove: "w" | "b" = fen.trim().split(/\s+/)[1] === "b" ? "b" : "w";
  const sign = sideToMove === "b" ? -1 : 1;

  if (category === "checkmate") {
    return { whiteMate: 0, matedSide: sideToMove };
  }
  if (category === "stalemate" || category === "draw") {
    return { whiteCp: 0 };
  }
  if (category === "cursed-win") {
    return { whiteCp: 100 * sign };
  }
  if (category === "blessed-loss") {
    return { whiteCp: -100 * sign };
  }
  if (category === "win" || category === "maybe-win") {
    if (dtm !== null && Math.abs(dtm) > 0) {
      return { whiteMate: Math.max(1, Math.ceil(Math.abs(dtm) / 2)) * sign };
    }
    return { whiteCp: 950 * sign };
  }
  if (category === "loss" || category === "maybe-loss") {
    if (dtm !== null && Math.abs(dtm) > 0) {
      return { whiteMate: -Math.max(1, Math.ceil(Math.abs(dtm) / 2)) * sign };
    }
    return { whiteCp: -950 * sign };
  }
  return { whiteCp: 0 };
}

async function fetchTablebaseWithTimeout(
  fen: string,
  cache: Map<string, TablebaseResult | null>,
  signal?: AbortSignal,
): Promise<TablebaseResult | null> {
  if (!canQueryTablebase(fen)) return null;
  if (cache.has(fen)) return cache.get(fen) ?? null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TABLEBASE_TIMEOUT_MS);
  const onParentAbort = () => controller.abort();
  signal?.addEventListener("abort", onParentAbort, { once: true });

  try {
    const result = await fetchTablebase(fen, controller.signal);
    if (signal?.aborted) throw createAbortError();
    cache.set(fen, result);
    return result;
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw createAbortError();
    cache.set(fen, null);
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onParentAbort);
  }
}

interface RawSearchLine {
  multipv: number;
  depth: number;
  nodes: number;
  cp?: number;
  mate?: number;
  pvUci: string[];
}

interface SearchSummary {
  lines: EnginePvLine[];
  achievedDepth: number;
  achievedNodes: number;
}

interface LineWaiter {
  onLine: (line: string) => boolean;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  signal?: AbortSignal;
  onAbort?: () => void;
}

/**
 * Strictly serialized UCI worker session dedicated to Game Review,
 * Deep Position Check, and Retry evaluation.
 */
class ReviewWorkerSession {
  private worker: Worker | null = null;
  private waiter: LineWaiter | null = null;
  private appliedMultiPv: number | null = null;
  private terminated = false;

  async init(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) throw createAbortError();
    if (this.terminated) throw createAbortError();

    const worker = new Worker(WORKER_SCRIPT_URL);
    this.worker = worker;
    worker.onmessage = (event: MessageEvent<string>) => {
      if (this.terminated) return;
      const raw = String(event.data);
      const lines = raw.split(/\r?\n/);
      for (const l of lines) {
        const trimmed = l.trim();
        if (!trimmed) continue;
        const active = this.waiter;
        if (!active) continue;
        const done = active.onLine(trimmed);
        if (done) {
          this.clearWaiter();
        }
      }
    };
    worker.onerror = () => {
      this.terminate();
    };

    await this.sendAndWait(
      "uci",
      (line) => line === "uciok",
      INIT_TIMEOUT_MS,
      signal,
    );
    await this.isReady(signal);
  }

  async newGame(signal?: AbortSignal): Promise<void> {
    this.assertAlive(signal);
    this.worker?.postMessage(`setoption name Hash value ${WORKER_HASH_MB}`);
    this.worker?.postMessage("ucinewgame");
    await this.isReady(signal);
  }

  async isReady(signal?: AbortSignal): Promise<void> {
    await this.sendAndWait(
      "isready",
      (line) => line === "readyok",
      READY_TIMEOUT_MS,
      signal,
    );
  }

  private async ensureMultiPv(
    multiPv: 1 | 2 | 3,
    signal?: AbortSignal,
  ): Promise<void> {
    if (this.appliedMultiPv === multiPv) return;
    this.assertAlive(signal);
    this.worker?.postMessage(`setoption name MultiPV value ${multiPv}`);
    this.appliedMultiPv = multiPv;
    await this.isReady(signal);
  }

  async searchNodes(
    fen: string,
    nodes: number,
    multiPv: 1 | 2 | 3,
    maxPvPlies: number,
    signal?: AbortSignal,
  ): Promise<SearchSummary> {
    this.assertAlive(signal);
    await this.ensureMultiPv(multiPv, signal);

    const rawLines = new Map<number, RawSearchLine>();
    let bestMoveToken: string | undefined;
    let maxDepth = 0;
    let maxNodes = 0;

    // Generous adaptive timeout so ultra (1.5M–2M nodes) finishes safely on slower CPUs.
    const timeoutMs = Math.max(30_000, Math.ceil(nodes / 15_000) * 1_000);

    this.worker?.postMessage(`position fen ${fen}`);

    await this.sendAndWait(
      `go nodes ${Math.max(1_000, Math.round(nodes))}`,
      (line) => {
        if (line.startsWith("bestmove ")) {
          const token = line.split(/\s+/)[1];
          if (token && token !== "(none)") {
            bestMoveToken = token;
          }
          return true;
        }

        if (!line.startsWith("info ")) return false;
        if (/\b(lowerbound|upperbound)\b/.test(line)) return false;

        const pvIdx = line.indexOf(" pv ");
        if (pvIdx === -1) return false;

        const depthMatch = line.match(/\bdepth (\d+)/);
        if (!depthMatch) return false;
        const depth = Number(depthMatch[1]);

        const nodesMatch = line.match(/\bnodes (\d+)/);
        const reportedNodes = nodesMatch ? Number(nodesMatch[1]) : maxNodes;

        const cpMatch = line.match(/\bscore cp (-?\d+)/);
        const mateMatch = line.match(/\bscore mate (-?\d+)/);
        if (!cpMatch && !mateMatch) return false;

        const mpvMatch = line.match(/\bmultipv (\d+)/);
        const multipv = mpvMatch ? Number(mpvMatch[1]) : 1;
        if (multipv > multiPv) return false;

        const pvUci = line
          .slice(pvIdx + 4)
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, maxPvPlies);
        if (pvUci.length === 0) return false;

        if (depth > maxDepth) maxDepth = depth;
        if (reportedNodes > maxNodes) maxNodes = reportedNodes;

        const entry: RawSearchLine = {
          multipv,
          depth,
          nodes: reportedNodes,
          pvUci,
        };
        if (cpMatch) {
          entry.cp = Number(cpMatch[1]);
        } else if (mateMatch) {
          entry.mate = Number(mateMatch[1]);
        }
        rawLines.set(multipv, entry);
        return false;
      },
      timeoutMs,
      signal,
    );

    const sorted = Array.from(rawLines.values()).sort(
      (a, b) => a.multipv - b.multipv,
    );

    const lines: EnginePvLine[] = sorted.map((raw) => {
      const normalized = normalizeToWhiteEval(
        { cp: raw.cp, mate: raw.mate },
        fen,
      );
      return {
        multipv: raw.multipv,
        depth: raw.depth,
        nodes: raw.nodes,
        ...normalized,
        bestMoveUci: raw.pvUci[0],
        pvUci: raw.pvUci,
        pvSan: uciListToSan(fen, raw.pvUci, maxPvPlies),
      };
    });

    // If Stockfish returned bestmove with no info PV (rare instant edge case), record it.
    if (lines.length === 0 && bestMoveToken) {
      lines.push({
        multipv: 1,
        depth: maxDepth,
        nodes: maxNodes,
        whiteCp: 0,
        bestMoveUci: bestMoveToken,
        pvUci: [bestMoveToken],
        pvSan: uciListToSan(fen, [bestMoveToken], maxPvPlies),
      });
    }

    return {
      lines,
      achievedDepth: maxDepth,
      achievedNodes: maxNodes,
    };
  }

  terminate(): void {
    if (this.terminated) return;
    this.terminated = true;

    const active = this.waiter;
    this.clearWaiter();

    if (this.worker) {
      this.worker.onmessage = null;
      this.worker.onerror = null;
      try {
        this.worker.postMessage("stop");
      } catch {
        // Ignore postMessage failure during termination.
      }
      this.worker.terminate();
      this.worker = null;
    }

    if (active) {
      active.reject(createAbortError());
    }
  }

  private assertAlive(signal?: AbortSignal): void {
    if (signal?.aborted) {
      this.terminate();
      throw createAbortError();
    }
    if (this.terminated || !this.worker) {
      throw createAbortError();
    }
  }

  private clearWaiter(): void {
    const active = this.waiter;
    if (!active) return;
    this.waiter = null;
    clearTimeout(active.timer);
    if (active.signal && active.onAbort) {
      active.signal.removeEventListener("abort", active.onAbort);
    }
  }

  private sendAndWait(
    command: string,
    predicate: (line: string) => boolean,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<void> {
    this.assertAlive(signal);

    return new Promise((resolve, reject) => {
      const onAbort = () => {
        this.terminate();
      };

      const timer = setTimeout(() => {
        if (this.waiter) {
          this.clearWaiter();
          this.terminate();
          reject(new Error(`Stockfish command timed out: ${command}`));
        }
      }, timeoutMs);

      this.waiter = {
        onLine: (line) => {
          if (predicate(line)) {
            resolve();
            return true;
          }
          return false;
        },
        reject,
        timer,
        signal,
        onAbort,
      };

      if (signal) {
        signal.addEventListener("abort", onAbort, { once: true });
      }

      try {
        this.worker?.postMessage(command);
      } catch {
        this.terminate();
        reject(createAbortError());
      }
    });
  }
}

interface ParsedGameTimeline {
  fens: string[];
  legalCounts: number[];
  onlyLegalUcis: (string | undefined)[];
  moves: {
    ply: number;
    moveNumber: number;
    mover: "w" | "b";
    san: string;
    uci: string;
    from: string;
    to: string;
    fenBefore: string;
    fenAfter: string;
  }[];
}

function buildTimeline(initialFen: string, uciMoves: string[]): ParsedGameTimeline {
  const chess = new Chess(initialFen);
  const fens: string[] = [chess.fen()];
  const startLegal = chess.moves({ verbose: true });
  const legalCounts: number[] = [startLegal.length];
  const onlyLegalUcis: (string | undefined)[] = [
    startLegal.length === 1
      ? `${startLegal[0].from}${startLegal[0].to}${startLegal[0].promotion ?? ""}`
      : undefined,
  ];
  const moves: ParsedGameTimeline["moves"] = [];

  for (let i = 0; i < uciMoves.length; i += 1) {
    const rawUci = uciMoves[i].trim().toLowerCase();
    const from = rawUci.slice(0, 2);
    const to = rawUci.slice(2, 4);
    const promotion = rawUci.length > 4 ? rawUci[4] : undefined;
    const fenBefore = chess.fen();
    const mover = chess.turn();
    const moveNumber = Math.max(
      1,
      Number.parseInt(fenBefore.split(/\s+/)[5] ?? "1", 10) || 1,
    );

    const moved = chess.move({ from, to, promotion });
    if (!moved) break;

    const uci = `${moved.from}${moved.to}${moved.promotion ?? ""}`;
    const fenAfter = chess.fen();
    const nextLegal = chess.moves({ verbose: true });

    fens.push(fenAfter);
    legalCounts.push(nextLegal.length);
    onlyLegalUcis.push(
      nextLegal.length === 1
        ? `${nextLegal[0].from}${nextLegal[0].to}${nextLegal[0].promotion ?? ""}`
        : undefined,
    );
    moves.push({
      ply: i + 1,
      moveNumber,
      mover,
      san: moved.san,
      uci,
      from: moved.from,
      to: moved.to,
      fenBefore,
      fenAfter,
    });
  }

  return { fens, legalCounts, onlyLegalUcis, moves };
}

function createEmptyCounts(): Record<MoveClassification, number> {
  return CLASSIFICATION_ORDER.reduce(
    (acc, key) => {
      acc[key] = 0;
      return acc;
    },
    {} as Record<MoveClassification, number>,
  );
}

export interface RunGameReviewOptions {
  initialFen: string;
  uciMoves: string[];
  preset: ReviewPreset;
  signal?: AbortSignal;
  onProgress?: (progress: ReviewProgress) => void;
}

/**
 * Full two-pass warm-hash Stockfish Game Review.
 * Never calls /api/explorer; uses local offline openingBook + optional Syzygy
 * (<= 7 pieces, no castling) with graceful fallback to Stockfish.
 */
export async function runGameReview(
  options: RunGameReviewOptions,
): Promise<GameReviewResult> {
  const { initialFen, uciMoves, preset, signal, onProgress } = options;
  const presetConfig = REVIEW_PRESET_CONFIG[preset];
  const baseNodes = presetConfig.pass1Nodes;
  const pass2Nodes = presetConfig.pass2Nodes;
  const pass2MultiPv = presetConfig.pass2MultiPv;
  const pass2MaxPlies = presetConfig.pass2MaxPlies;

  // Ensure full offline opening book is loaded once before Pass 1 begins.
  await loadOpeningBook();
  if (signal?.aborted) throw createAbortError();

  const timeline = buildTimeline(initialFen, uciMoves);
  const totalMoves = timeline.moves.length;
  const totalPositions = timeline.fens.length;

  // Book continuity rule: mark book if FEN hits book AND game hasn't been out
  // of book for more than 1 ply prior (prevents random late transpositions).
  const bookOpenings = timeline.fens.map((fen, ply) =>
    ply > 0 && ply <= BOOK_MAX_PLY ? lookupOpening(fen) : null,
  );
  const isBookMove: boolean[] = new Array(totalMoves + 1).fill(false);
  let lastBookPly = 0;
  let detectedOpening: { eco: string; name: string } | null = null;
  let outOfBookStreak = 0;
  for (let ply = 1; ply <= Math.min(BOOK_MAX_PLY, totalMoves); ply += 1) {
    const info = bookOpenings[ply];
    if (info) {
      isBookMove[ply] = true;
      lastBookPly = ply;
      detectedOpening = info;
      outOfBookStreak = 0;
    } else {
      outOfBookStreak += 1;
      if (outOfBookStreak > 1) break;
    }
  }

  const tbCache = new Map<string, TablebaseResult | null>();
  const positions: EvaluatedPosition[] = new Array(totalPositions);

  // Shared monotonic progress tracker so percentage never jumps backward.
  let maxPercent = 0;
  const reportMonotonic = (next: ReviewProgress) => {
    const safePercent = Math.max(maxPercent, Math.min(100, next.percent));
    maxPercent = safePercent;
    onProgress?.({ ...next, percent: safePercent });
  };

  // Pre-classify positions so only real search targets go to the worker pool.
  // ALWAYS evaluate fen[lastBookPly] with Stockfish so the first move out of book
  // has an exact pre-move Stockfish evaluation.
  const pass1SearchIndicesBackward: number[] = [];
  const forcedSingleIndices: number[] = [];
  for (let i = totalPositions - 1; i >= 0; i -= 1) {
    const fen = timeline.fens[i];

    const terminal = getTerminalEvaluation(fen);
    if (terminal) {
      positions[i] = terminal;
      continue;
    }

    if (timeline.legalCounts[i] === 1 && i < totalPositions - 1) {
      forcedSingleIndices.push(i);
      continue;
    }

    const isInteriorBook =
      i < lastBookPly && (i === 0 ? isBookMove[1] : isBookMove[i]);
    if (isInteriorBook && i < totalPositions - 1) {
      const neutralEval: NormalizedEval = { whiteCp: 20 };
      const playedNextUci = timeline.moves[i]?.uci;
      const bestLineUci = playedNextUci ? [playedNextUci] : [];
      positions[i] = {
        fen,
        eval: neutralEval,
        winPctWhite: evalToWinPctWhite(neutralEval),
        depth: 0,
        nodes: 0,
        bestMoveUci: playedNextUci,
        bestLineUci,
        bestLineSan: uciListToSan(fen, bestLineUci, MAX_PV_PLIES_REVIEW),
        source: "book",
      };
      continue;
    }

    pass1SearchIndicesBackward.push(i);
  }

  const poolSize = Math.max(
    1,
    Math.min(getReviewPoolSize(), Math.max(1, pass1SearchIndicesBackward.length)),
  );
  const pool: ReviewWorkerSession[] = [];
  const startedAt = performance.now();

  try {
    for (let w = 0; w < poolSize; w += 1) {
      const session = new ReviewWorkerSession();
      pool.push(session);
    }

    await Promise.all(
      pool.map(async (session) => {
        await session.init(signal);
        await session.newGame(signal);
      }),
    );

    // ------------------------------------------------------------------
    // PASS 1: Contiguous backward chunks across worker pool (warm hash)
    // ------------------------------------------------------------------
    const pass1Total = pass1SearchIndicesBackward.length;
    let pass1Completed = 0;
    const preDoneCount = totalPositions - pass1Total;

    const emitPass1 = () => {
      pass1Completed += 1;
      const elapsedSec = (performance.now() - startedAt) / 1000;
      const avg = pass1Completed > 0 ? elapsedSec / pass1Completed : 0;
      const remaining = Math.max(0, pass1Total - pass1Completed);
      const totalDone = preDoneCount + pass1Completed;
      reportMonotonic({
        phase: "pass1",
        current: totalDone,
        total: totalPositions,
        percent: Math.min(68, Math.round((totalDone / totalPositions) * 68)),
        estimatedRemainingSec:
          pass1Completed >= 2 ? Math.ceil(avg * remaining + 2) : undefined,
      });
    };

    if (pass1Total > 0) {
      const chunkSize = Math.ceil(pass1Total / pool.length);
      await Promise.all(
        pool.map(async (session, workerIdx) => {
          const start = workerIdx * chunkSize;
          const chunk = pass1SearchIndicesBackward.slice(start, start + chunkSize);

          for (const i of chunk) {
            if (signal?.aborted) throw createAbortError();
            const fen = timeline.fens[i];

            // Syzygy tablebase at <= 7 pieces (no castling), fallback to Stockfish on error
            if (canQueryTablebase(fen)) {
              const tb = await fetchTablebaseWithTimeout(fen, tbCache, signal);
              if (tb && tb.category !== "unknown") {
                const tbEval = tablebaseToEval(tb.category, tb.dtm, fen);
                const bestMove = tb.moves[0];
                const bestLineUci = bestMove ? [bestMove.uci] : [];
                const bestLineSan = bestMove ? [bestMove.san] : [];
                positions[i] = {
                  fen,
                  eval: tbEval,
                  winPctWhite: evalToWinPctWhite(tbEval),
                  depth: 0,
                  nodes: 0,
                  bestMoveUci: bestMove?.uci,
                  bestLineUci,
                  bestLineSan,
                  source: "tablebase",
                  tablebase: {
                    category: tb.category,
                    dtm: tb.dtm,
                    dtz: tb.dtz,
                  },
                };
                emitPass1();
                continue;
              }
            }

            const summary = await session.searchNodes(
              fen,
              baseNodes,
              1,
              MAX_PV_PLIES_REVIEW,
              signal,
            );
            const top = summary.lines[0];
            const normEval: NormalizedEval = top
              ? {
                  whiteCp: top.whiteCp,
                  whiteMate: top.whiteMate,
                  matedSide: top.matedSide,
                }
              : { whiteCp: 0 };

            positions[i] = {
              fen,
              eval: normEval,
              winPctWhite: evalToWinPctWhite(normEval),
              depth: top?.depth ?? summary.achievedDepth,
              nodes: top?.nodes ?? summary.achievedNodes,
              bestMoveUci: top?.bestMoveUci,
              bestLineUci: top?.pvUci ?? [],
              bestLineSan: top?.pvSan ?? [],
              source: "stockfish",
            };
            emitPass1();
          }
        }),
      );
    }

    // Backfill single-legal-move positions from child evaluations (backward order).
    forcedSingleIndices.sort((a, b) => b - a);
    for (const i of forcedSingleIndices) {
      const child = positions[i + 1];
      if (!child) continue;
      const fen = timeline.fens[i];
      const forcedUci = timeline.onlyLegalUcis[i]!;
      const bestLineUci = [forcedUci, ...child.bestLineUci].slice(
        0,
        MAX_PV_PLIES_REVIEW,
      );
      positions[i] = {
        fen,
        eval: child.eval,
        winPctWhite: child.winPctWhite,
        depth: child.depth,
        nodes: child.nodes,
        bestMoveUci: forcedUci,
        bestLineUci,
        bestLineSan: uciListToSan(fen, bestLineUci, MAX_PV_PLIES_REVIEW),
        source: child.source,
        tablebase: child.tablebase,
      };
    }

    // ------------------------------------------------------------------
    // PASS 2: Distributed MultiPV verification on critical plies
    // ------------------------------------------------------------------
    interface CriticalCandidate {
      ply: number;
      priority: number;
    }

    const candidates: CriticalCandidate[] = [];
    for (const m of timeline.moves) {
      if (isBookMove[m.ply]) continue;
      if (timeline.legalCounts[m.ply - 1] <= 1) continue;
      const prePos = positions[m.ply - 1];
      const postPos = positions[m.ply];
      if (!prePos || !postPos) continue;
      if (prePos.source !== "stockfish") continue;

      const winBefore = evalToMoverWinPct(prePos.eval, m.mover);
      const winAfter = evalToMoverWinPct(postPos.eval, m.mover);
      const deltaWin = Math.max(0, winBefore - winAfter);
      const mateSwing =
        isMateForMover(prePos.eval, m.mover) !==
          isMateForMover(postPos.eval, m.mover) ||
        isMateAgainstMover(prePos.eval, m.mover) !==
          isMateAgainstMover(postPos.eval, m.mover);
      const isSac = isObjectiveNonPawnSacrifice(
        m.fenBefore,
        m.uci,
        m.fenAfter,
        m.mover,
      );
      const isSharpBest =
        prePos.bestMoveUci === m.uci &&
        Math.abs(prePos.eval.whiteCp ?? 0) < 500;

      if (deltaWin >= 5 || mateSwing || isSac || isSharpBest) {
        let priority = deltaWin;
        if (mateSwing) priority += 100;
        if (isSac) priority += 60;
        if (isSharpBest && deltaWin < 5) priority += 2;
        candidates.push({ ply: m.ply, priority });
      }
    }

    candidates.sort((a, b) => b.priority - a.priority);
    const selectedPlies = candidates
      .slice(0, pass2MaxPlies)
      .map((c) => c.ply)
      .sort((a, b) => a - b);

    const estimatedPass2Total = Math.max(1, selectedPlies.length);
    let pass2Done = 0;
    let nextPass2Idx = 0;
    const pass2Start = performance.now();

    if (selectedPlies.length > 0) {
      await Promise.all(
        pool.map(async (session) => {
          while (true) {
            if (signal?.aborted) throw createAbortError();
            const idx = nextPass2Idx;
            nextPass2Idx += 1;
            if (idx >= selectedPlies.length) break;

            const ply = selectedPlies[idx];
            const preIdx = ply - 1;
            const fen = timeline.fens[preIdx];

            const summary = await session.searchNodes(
              fen,
              pass2Nodes,
              pass2MultiPv,
              MAX_PV_PLIES_REVIEW,
              signal,
            );

            if (summary.lines.length > 0) {
              const primary = summary.lines[0];
              const normEval: NormalizedEval = {
                whiteCp: primary.whiteCp,
                whiteMate: primary.whiteMate,
                matedSide: primary.matedSide,
              };
              positions[preIdx] = {
                ...positions[preIdx],
                eval: normEval,
                winPctWhite: evalToWinPctWhite(normEval),
                depth: primary.depth || summary.achievedDepth,
                nodes: primary.nodes || summary.achievedNodes,
                bestMoveUci: primary.bestMoveUci,
                bestLineUci: primary.pvUci,
                bestLineSan: primary.pvSan,
                multiPvLines: summary.lines,
                source: "stockfish",
              };
            }

            pass2Done += 1;
            const elapsedSec = (performance.now() - pass2Start) / 1000;
            const avg = pass2Done > 0 ? elapsedSec / pass2Done : 0;
            reportMonotonic({
              phase: "pass2",
              current: pass2Done,
              total: estimatedPass2Total,
              percent: Math.min(
                92,
                68 + Math.round((pass2Done / estimatedPass2Total) * 24),
              ),
              estimatedRemainingSec: Math.max(
                0,
                Math.ceil(avg * (estimatedPass2Total - pass2Done)),
              ),
            });
          }
        }),
      );
    }

    // Deepen short refutation lines (< 3 plies) on flagged errors across the pool.
    const refutationTargets: number[] = [];
    for (const m of timeline.moves) {
      if (isBookMove[m.ply]) continue;
      const prePos = positions[m.ply - 1];
      const postPos = positions[m.ply];
      if (!prePos || !postPos) continue;
      if (postPos.source !== "stockfish") continue;
      if (postPos.bestLineUci.length >= 3) continue;

      const winBefore = evalToMoverWinPct(prePos.eval, m.mover);
      const winAfter = evalToMoverWinPct(postPos.eval, m.mover);
      const deltaWin = Math.max(0, winBefore - winAfter);
      if (deltaWin >= 5) {
        refutationTargets.push(m.ply);
      }
    }

    if (refutationTargets.length > 0) {
      let nextRefIdx = 0;
      let refDone = 0;
      await Promise.all(
        pool.map(async (session) => {
          while (true) {
            if (signal?.aborted) throw createAbortError();
            const idx = nextRefIdx;
            nextRefIdx += 1;
            if (idx >= refutationTargets.length) break;

            const ply = refutationTargets[idx];
            const postPos = positions[ply];
            const summary = await session.searchNodes(
              postPos.fen,
              baseNodes,
              1,
              MAX_PV_PLIES_REVIEW,
              signal,
            );
            const top = summary.lines[0];
            if (top && top.pvUci.length > postPos.bestLineUci.length) {
              const normEval: NormalizedEval = {
                whiteCp: top.whiteCp,
                whiteMate: top.whiteMate,
                matedSide: top.matedSide,
              };
              positions[ply] = {
                ...postPos,
                eval: normEval,
                winPctWhite: evalToWinPctWhite(normEval),
                depth: Math.max(postPos.depth, top.depth),
                nodes: Math.max(postPos.nodes, top.nodes),
                bestMoveUci: top.bestMoveUci ?? postPos.bestMoveUci,
                bestLineUci: top.pvUci,
                bestLineSan: top.pvSan,
              };
            }

            refDone += 1;
            reportMonotonic({
              phase: "pass2",
              current: estimatedPass2Total,
              total: estimatedPass2Total,
              percent: Math.min(
                98,
                92 + Math.round((refDone / refutationTargets.length) * 6),
              ),
            });
          }
        }),
      );
    }

    // ------------------------------------------------------------------
    // FINALIZING: Classify moves, accuracy, ACPL, phases, key moments
    // ------------------------------------------------------------------
    reportMonotonic({
      phase: "finalizing",
      current: 1,
      total: 1,
      percent: 99,
    });

    const phaseInput = timeline.moves.map((m) => ({
      fenAfter: m.fenAfter,
      moveNumber: m.moveNumber,
      isBook: isBookMove[m.ply],
    }));
    const phasesByMove = assignGamePhases(phaseInput);

    const whiteCounts = createEmptyCounts();
    const blackCounts = createEmptyCounts();
    const winPctByPly = positions.map((p) => p.winPctWhite);

    const reviewedMoves: ReviewedMove[] = timeline.moves.map((m, idx) => {
      const prePos = positions[m.ply - 1];
      const postPos = positions[m.ply];
      const prevMoveTo = idx > 0 ? timeline.moves[idx - 1].to : undefined;
      const winPctBeforeMover = evalToMoverWinPct(prePos.eval, m.mover);
      const winPctAfterMover = evalToMoverWinPct(postPos.eval, m.mover);
      const deltaWinPct = Math.max(0, winPctBeforeMover - winPctAfterMover);
      const isBookMatch = isBookMove[m.ply];
      const gapOver2ndWinPct = computeGapOver2ndWinPct(
        prePos.multiPvLines,
        m.mover,
      );
      const uniqueMate = hasUniqueForcedMate(prePos.multiPvLines, m.mover);
      const isSacrifice =
        !isBookMatch &&
        isObjectiveNonPawnSacrifice(m.fenBefore, m.uci, m.fenAfter, m.mover);
      const isTrivialCapture =
        !isBookMatch &&
        isTrivialRecaptureOrFreeCapture(m.fenBefore, m.uci, prevMoveTo);

      const classification = classifyMove({
        mover: m.mover,
        ply: m.ply,
        playedUci: m.uci,
        bestMoveUci: prePos.bestMoveUci,
        legalMovesCount: timeline.legalCounts[m.ply - 1],
        evalBefore: prePos.eval,
        evalAfter: postPos.eval,
        winPctBeforeMover,
        winPctAfterMover,
        deltaWinPct,
        isBookMatch,
        gapOver2ndWinPct,
        uniqueMate,
        isSacrifice,
        isTrivialCapture,
      });

      const isBook = classification === "book";
      const moveAccuracy = isBook ? 100 : computeMoveAccuracy(deltaWinPct);

      if (m.mover === "w") whiteCounts[classification] += 1;
      else blackCounts[classification] += 1;

      const bestMoveSan =
        prePos.bestLineSan[0] ??
        (prePos.bestMoveUci
          ? uciListToSan(m.fenBefore, [prePos.bestMoveUci], 1)[0]
          : undefined);

      const facts = buildFactualCallouts({
        mover: m.mover,
        classification,
        playedUci: m.uci,
        fenBefore: m.fenBefore,
        fenAfter: m.fenAfter,
        evalBefore: prePos.eval,
        evalAfter: postPos.eval,
        bestMoveUci: prePos.bestMoveUci,
        bestMoveSan,
        bestLineUci: prePos.bestLineUci,
        refutationLineUci: postPos.bestLineUci,
        multiPvLines: prePos.multiPvLines,
        gapOver2ndWinPct,
        tbBefore: prePos.tablebase?.category,
        tbAfter: postPos.tablebase?.category,
      });

      return {
        ply: m.ply,
        moveNumber: m.moveNumber,
        mover: m.mover,
        san: m.san,
        uci: m.uci,
        from: m.from,
        to: m.to,
        fenBefore: m.fenBefore,
        fenAfter: m.fenAfter,
        phase: phasesByMove[idx],
        legalMovesCount: timeline.legalCounts[m.ply - 1],
        classification,
        winPctBeforeMover,
        winPctAfterMover,
        deltaWinPct,
        moveAccuracy,
        evalBefore: prePos.eval,
        evalAfter: postPos.eval,
        winPctWhiteAfter: postPos.winPctWhite,
        bestMoveUci: prePos.bestMoveUci,
        bestMoveSan,
        bestLineUci: prePos.bestLineUci,
        bestLineSan: prePos.bestLineSan,
        refutationLineUci: postPos.bestLineUci,
        refutationLineSan: postPos.bestLineSan,
        multiPvLines: prePos.multiPvLines,
        depth: prePos.depth,
        nodes: prePos.nodes,
        source: prePos.source,
        gapOver2ndWinPct,
        isSacrifice,
        isBook,
        opening: bookOpenings[m.ply] ?? undefined,
        facts,
      };
    });

    const whiteEntries = reviewedMoves
      .filter((m) => m.mover === "w")
      .map((m) => ({ ply: m.ply, accuracy: m.moveAccuracy, isBook: m.isBook }));
    const blackEntries = reviewedMoves
      .filter((m) => m.mover === "b")
      .map((m) => ({ ply: m.ply, accuracy: m.moveAccuracy, isBook: m.isBook }));

    const whiteAccuracy = computeGameAccuracy(
      winPctByPly,
      whiteEntries,
      totalMoves,
    );
    const blackAccuracy = computeGameAccuracy(
      winPctByPly,
      blackEntries,
      totalMoves,
    );

    const whiteAcpl = computeAcpl(
      reviewedMoves
        .filter((m) => m.mover === "w")
        .map((m) => ({
          cpLoss: computeMoverCpLoss(m.evalBefore, m.evalAfter, "w"),
          isBook: m.isBook,
        })),
    );
    const blackAcpl = computeAcpl(
      reviewedMoves
        .filter((m) => m.mover === "b")
        .map((m) => ({
          cpLoss: computeMoverCpLoss(m.evalBefore, m.evalAfter, "b"),
          isBook: m.isBook,
        })),
    );

    const phaseOrder: GamePhase[] = ["opening", "middlegame", "endgame"];
    const phases: PhaseAccuracy[] = phaseOrder
      .map((phase) => {
        const subset = reviewedMoves.filter((m) => m.phase === phase);
        if (subset.length === 0) return null;
        const wSub = subset
          .filter((m) => m.mover === "w")
          .map((m) => ({
            ply: m.ply,
            accuracy: m.moveAccuracy,
            isBook: m.isBook,
          }));
        const bSub = subset
          .filter((m) => m.mover === "b")
          .map((m) => ({
            ply: m.ply,
            accuracy: m.moveAccuracy,
            isBook: m.isBook,
          }));
        return {
          phase,
          white: computeGameAccuracy(winPctByPly, wSub, totalMoves),
          black: computeGameAccuracy(winPctByPly, bSub, totalMoves),
          moveCount: subset.length,
        };
      })
      .filter((p): p is PhaseAccuracy => p !== null);

    const keyMomentPlies = reviewedMoves
      .filter((m) => !m.isBook && m.deltaWinPct > 0)
      .sort((a, b) => b.deltaWinPct - a.deltaWinPct)
      .slice(0, 5)
      .map((m) => m.ply);

    return {
      gameSignature: buildReviewGameSignature(
        timeline.fens[0],
        timeline.moves.map((m) => m.uci),
      ),
      preset,
      nodesPerPosition: baseNodes,
      initialFen: timeline.fens[0],
      opening: detectedOpening,
      positions,
      moves: reviewedMoves,
      whiteAccuracy,
      blackAccuracy,
      whiteAcpl,
      blackAcpl,
      phases,
      counts: {
        white: whiteCounts,
        black: blackCounts,
      },
      keyMomentPlies,
      completedAt: Date.now(),
    };
  } finally {
    for (const session of pool) {
      session.terminate();
    }
  }
}

/**
 * Bare-FEN MultiPV 3 deep check at the chosen node budget.
 */
export async function runDeepPositionCheck(
  fen: string,
  preset: ReviewPreset,
  signal?: AbortSignal,
): Promise<DeepPositionResult> {
  const nodesBudget = REVIEW_PRESET_NODES[preset];
  const terminal = getTerminalEvaluation(fen);
  if (terminal) {
    return {
      fen,
      preset,
      nodesBudget,
      achievedDepth: 0,
      achievedNodes: 0,
      lines: [],
      gapOver2ndWinPct: null,
    };
  }

  const session = new ReviewWorkerSession();
  try {
    await session.init(signal);
    await session.newGame(signal);
    const summary = await session.searchNodes(
      fen,
      nodesBudget,
      3,
      MAX_PV_PLIES_DEEP,
      signal,
    );
    const mover: "w" | "b" = fen.trim().split(/\s+/)[1] === "b" ? "b" : "w";
    const gap = computeGapOver2ndWinPct(summary.lines, mover) ?? null;

    return {
      fen,
      preset,
      nodesBudget,
      achievedDepth: summary.achievedDepth,
      achievedNodes: summary.achievedNodes,
      lines: summary.lines,
      gapOver2ndWinPct: gap,
    };
  } finally {
    session.terminate();
  }
}

/**
 * Fast evaluation of a single candidate move for Retry Mistakes when the user
 * plays a legal move outside the precomputed Pass-2 MultiPV 3 list.
 */
export async function evaluateSingleMove(
  preMoveFen: string,
  playedUci: string,
  evalBefore: NormalizedEval,
  bestMoveSan: string | undefined,
  nodes = RETRY_EVAL_NODES,
  signal?: AbortSignal,
): Promise<RetryEvalResult> {
  const chess = new Chess(preMoveFen);
  const mover = chess.turn();
  const moved = chess.move({
    from: playedUci.slice(0, 2),
    to: playedUci.slice(2, 4),
    promotion: playedUci.length > 4 ? playedUci[4] : undefined,
  });
  if (!moved) {
    throw new Error("Illegal retry move");
  }
  const postFen = chess.fen();
  const canonicalUci = `${moved.from}${moved.to}${moved.promotion ?? ""}`;

  const terminal = getTerminalEvaluation(postFen);
  let evalAfter: NormalizedEval;

  if (terminal) {
    evalAfter = terminal.eval;
  } else {
    const session = new ReviewWorkerSession();
    try {
      await session.init(signal);
      const summary = await session.searchNodes(postFen, nodes, 1, 6, signal);
      const top = summary.lines[0];
      evalAfter = top
        ? {
            whiteCp: top.whiteCp,
            whiteMate: top.whiteMate,
            matedSide: top.matedSide,
          }
        : { whiteCp: 0 };
    } finally {
      session.terminate();
    }
  }

  const winBefore = evalToMoverWinPct(evalBefore, mover);
  const winAfter = evalToMoverWinPct(evalAfter, mover);
  const deltaWinPct = Math.max(0, winBefore - winAfter);
  const moveAccuracy = computeMoveAccuracy(deltaWinPct);

  return {
    accepted: deltaWinPct <= RETRY_ACCEPT_DELTA_WIN_PCT,
    uci: canonicalUci,
    san: moved.san,
    deltaWinPct,
    evalAfter,
    moveAccuracy,
    bestMoveSan,
  };
}
