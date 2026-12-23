"use client";

import { useEffect, useState } from "react";
import { BookOpen, ChevronDown, ChevronUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { Card, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type ExplorerSource = "lichess" | "masters";

type ExplorerApiStatus =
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

interface ExplorerPayload {
  status: ExplorerApiStatus;
  opening: ExplorerOpening | null;
  total: ExplorerTotals;
  moves: ExplorerMove[];
}

interface FetchSnapshot {
  key: string;
  payload: ExplorerPayload;
}

const SOURCE_STORAGE_KEY = "chessnet:explorerSource:v1";
const OPEN_STORAGE_KEY = "chessnet:explorerOpen:v1";
const DEBOUNCE_MS = 150;
const LABEL_MIN_PCT = 18;

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) {
    const val = n / 1_000_000;
    return `${val >= 10 ? Math.round(val) : val.toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (n >= 1_000) {
    const val = n / 1_000;
    return `${val >= 10 ? Math.round(val) : val.toFixed(1).replace(/\.0$/, "")}K`;
  }
  return String(n);
}

function getWdbPercentages(
  white: number,
  draws: number,
  black: number,
): { wPct: number; dPct: number; bPct: number } {
  const total = white + draws + black;
  if (total <= 0) return { wPct: 0, dPct: 0, bPct: 0 };
  const wPct = Math.round((white / total) * 100);
  const dPct = Math.round((draws / total) * 100);
  const bPct = Math.max(0, 100 - wPct - dPct);
  return { wPct, dPct, bPct };
}

function readStoredSource(): ExplorerSource | null {
  try {
    const val = window.localStorage.getItem(SOURCE_STORAGE_KEY);
    if (val === "lichess" || val === "masters") return val;
    return null;
  } catch {
    return null;
  }
}

function writeStoredSource(source: ExplorerSource): void {
  try {
    window.localStorage.setItem(SOURCE_STORAGE_KEY, source);
  } catch {
    // Ignore storage errors.
  }
}

function readStoredOpen(): boolean | null {
  try {
    const val = window.localStorage.getItem(OPEN_STORAGE_KEY);
    if (val === "true") return true;
    if (val === "false") return false;
    return null;
  } catch {
    return null;
  }
}

function writeStoredOpen(open: boolean): void {
  try {
    window.localStorage.setItem(OPEN_STORAGE_KEY, String(open));
  } catch {
    // Ignore storage errors.
  }
}

function WdbBar({
  white,
  draws,
  black,
}: {
  white: number;
  draws: number;
  black: number;
}) {
  const { wPct, dPct, bPct } = getWdbPercentages(white, draws, black);

  return (
    <div
      className="flex h-[18px] w-full min-w-[78px] overflow-hidden rounded-[4px] border border-border-strong/60 bg-surface-elevated font-mono text-[10px] leading-none font-semibold tabular-nums"
      aria-hidden="true"
    >
      {wPct > 0 && (
        <span
          className="flex h-full items-center justify-center bg-[#f0eee9] text-[#141715]"
          style={{ width: `${wPct}%` }}
        >
          {wPct >= LABEL_MIN_PCT ? `${wPct}%` : ""}
        </span>
      )}
      {dPct > 0 && (
        <span
          className="flex h-full items-center justify-center bg-[#7b837e] text-white"
          style={{ width: `${dPct}%` }}
        >
          {dPct >= LABEL_MIN_PCT ? `${dPct}%` : ""}
        </span>
      )}
      {bPct > 0 && (
        <span
          className="flex h-full items-center justify-center bg-[#232725] text-[#eef1ef]"
          style={{ width: `${bPct}%` }}
        >
          {bPct >= LABEL_MIN_PCT ? `${bPct}%` : ""}
        </span>
      )}
    </div>
  );
}

export interface OpeningExplorerProps {
  fen: string;
  pieceCount: number;
  onSelectMove: (uci: string) => void;
}

export function OpeningExplorer({
  fen,
  pieceCount,
  onSelectMove,
}: OpeningExplorerProps) {
  const t = useTranslations("Explorer");
  const [source, setSource] = useState<ExplorerSource>("lichess");
  const [userOpen, setUserOpen] = useState(true);
  const [endgameOverrideOpen, setEndgameOverrideOpen] = useState<boolean | null>(
    null,
  );
  const [prefsRestored, setPrefsRestored] = useState(false);
  const [snapshot, setSnapshot] = useState<FetchSnapshot | null>(null);

  const isEndgame = pieceCount <= 7;
  const isOpen = isEndgame ? (endgameOverrideOpen ?? false) : userOpen;
  const requestKey = `${source}:${fen}`;

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const storedSource = readStoredSource();
      const storedOpen = readStoredOpen();
      if (storedSource) setSource(storedSource);
      if (storedOpen !== null) setUserOpen(storedOpen);
      setPrefsRestored(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!prefsRestored || !isOpen) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/explorer?source=${encodeURIComponent(source)}&fen=${encodeURIComponent(fen)}`,
          { signal: controller.signal },
        );
        if (!res.ok) {
          if (!controller.signal.aborted) {
            setSnapshot({
              key: requestKey,
              payload: {
                status: "unavailable",
                opening: null,
                total: { white: 0, draws: 0, black: 0, games: 0 },
                moves: [],
              },
            });
          }
          return;
        }
        const payload = (await res.json()) as ExplorerPayload;
        if (!controller.signal.aborted) {
          setSnapshot({ key: requestKey, payload });
        }
      } catch {
        if (!controller.signal.aborted) {
          setSnapshot({
            key: requestKey,
            payload: {
              status: "unavailable",
              opening: null,
              total: { white: 0, draws: 0, black: 0, games: 0 },
              moves: [],
            },
          });
        }
      }
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [fen, source, isOpen, prefsRestored, requestKey]);

  const handleToggleOpen = () => {
    if (isEndgame) {
      setEndgameOverrideOpen(!isOpen);
      return;
    }
    const next = !userOpen;
    setUserOpen(next);
    writeStoredOpen(next);
  };

  const handleSourceChange = (next: ExplorerSource) => {
    if (next === source) return;
    setSource(next);
    writeStoredSource(next);
    if (!isOpen) {
      if (isEndgame) {
        setEndgameOverrideOpen(true);
      } else {
        setUserOpen(true);
        writeStoredOpen(true);
      }
    }
  };

  const currentPayload =
    snapshot?.key === requestKey ? snapshot.payload : null;
  const isLoading = isOpen && currentPayload === null;

  return (
    <Card className="shrink-0 overflow-hidden">
      <CardHeader className={cn("gap-2 px-3 py-2", !isOpen && "border-b-0")}>
        <button
          type="button"
          onClick={handleToggleOpen}
          aria-expanded={isOpen}
          aria-label={isOpen ? t("collapse") : t("expand")}
          title={isOpen ? t("collapse") : t("expand")}
          className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-sm text-xs font-medium text-foreground outline-hidden hover:text-accent focus-visible:ring-3 focus-visible:ring-accent/35"
        >
          <BookOpen
            className="h-3.5 w-3.5 shrink-0 text-foreground-muted"
            aria-hidden="true"
          />
          <span className="truncate">{t("title")}</span>
          {isOpen ? (
            <ChevronUp
              className="h-3.5 w-3.5 shrink-0 text-foreground-muted"
              aria-hidden="true"
            />
          ) : (
            <ChevronDown
              className="h-3.5 w-3.5 shrink-0 text-foreground-muted"
              aria-hidden="true"
            />
          )}
        </button>

        <div
          role="group"
          aria-label={t("sourceGroup")}
          className="inline-flex h-6 shrink-0 items-center rounded-md border border-border bg-surface-elevated p-0.5"
        >
          {(["lichess", "masters"] as const).map((tab) => {
            const active = source === tab;
            return (
              <button
                key={tab}
                type="button"
                aria-pressed={active}
                onClick={() => handleSourceChange(tab)}
                className={cn(
                  "inline-flex h-full shrink-0 cursor-pointer items-center justify-center rounded-[4px] px-2 text-[11px] leading-none font-medium whitespace-nowrap transition-colors outline-hidden focus-visible:ring-3 focus-visible:ring-accent/35",
                  active
                    ? "bg-surface text-foreground shadow-xs"
                    : "text-foreground-muted hover:text-foreground",
                )}
              >
                {t(tab)}
              </button>
            );
          })}
        </div>
      </CardHeader>

      {isOpen && (
        <div className="flex max-h-[252px] flex-col overflow-hidden text-xs">
          {currentPayload?.status === "ok" && currentPayload.opening && (
            <div
              className="flex items-center gap-1.5 border-b border-border bg-surface-elevated/60 px-3 py-1.5 text-[11px] leading-snug"
              title={`${currentPayload.opening.eco} ${currentPayload.opening.name}`}
            >
              <span className="shrink-0 font-mono font-semibold text-accent">
                {currentPayload.opening.eco}
              </span>
              <span className="min-w-0 truncate text-foreground">
                {currentPayload.opening.name}
              </span>
            </div>
          )}

          {isLoading && (
            <div className="flex flex-col gap-2 p-3" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="grid grid-cols-[2.75rem_4.25rem_1fr] items-center gap-2"
                >
                  <div className="h-4 animate-pulse rounded-sm bg-surface-elevated" />
                  <div className="h-4 animate-pulse rounded-sm bg-surface-elevated" />
                  <div className="h-[18px] animate-pulse rounded-[4px] bg-surface-elevated" />
                </div>
              ))}
            </div>
          )}

          {!isLoading && currentPayload?.status === "not_configured" && (
            <p className="px-3 py-2.5 text-xs leading-relaxed text-foreground-muted">
              {t("notConfigured")}
            </p>
          )}

          {!isLoading && currentPayload?.status === "unauthorized" && (
            <p className="px-3 py-2.5 text-xs leading-relaxed text-danger">
              {t("unauthorized")}
            </p>
          )}

          {!isLoading && currentPayload?.status === "rate_limited" && (
            <p className="px-3 py-2.5 text-xs leading-relaxed text-warning">
              {t("rateLimited")}
            </p>
          )}

          {!isLoading && currentPayload?.status === "unavailable" && (
            <p className="px-3 py-2.5 text-xs leading-relaxed text-foreground-muted">
              {t("unavailable")}
            </p>
          )}

          {!isLoading &&
            currentPayload?.status === "ok" &&
            currentPayload.moves.length === 0 && (
              <p className="px-3 py-2.5 text-xs text-foreground-muted">
                {t("empty")}
              </p>
            )}

          {!isLoading &&
            currentPayload?.status === "ok" &&
            currentPayload.moves.length > 0 && (
              <>
                <div className="grid grid-cols-[minmax(2.6rem,auto)_minmax(4.4rem,auto)_1fr] items-center gap-2 border-b border-border bg-surface-elevated/40 px-3 py-1 text-[10px] font-medium text-foreground-muted">
                  <span>{t("moveCol")}</span>
                  <span className="text-right">{t("gamesCol")}</span>
                  <span className="text-right">{t("resultsCol")}</span>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-border/70">
                  {currentPayload.moves.map((move) => {
                    const { wPct, dPct, bPct } = getWdbPercentages(
                      move.white,
                      move.draws,
                      move.black,
                    );
                    const rowLabel = t("moveRowLabel", {
                      san: move.san,
                      games: move.games.toLocaleString(),
                      share: move.sharePercent.toFixed(0),
                      white: wPct,
                      draws: dPct,
                      black: bPct,
                    });

                    return (
                      <button
                        key={move.uci}
                        type="button"
                        onClick={() => onSelectMove(move.uci)}
                        aria-label={rowLabel}
                        title={rowLabel}
                        className="grid w-full cursor-pointer grid-cols-[minmax(2.6rem,auto)_minmax(4.4rem,auto)_1fr] items-center gap-2 px-3 py-1.5 text-left transition-colors outline-hidden hover:bg-surface-hover focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-accent/35"
                      >
                        <span className="font-mono text-xs font-semibold text-foreground">
                          {move.san}
                        </span>
                        <span className="flex items-baseline justify-end gap-1 font-mono text-[11px] tabular-nums">
                          <span className="text-foreground-muted">
                            {Math.round(move.sharePercent)}%
                          </span>
                          <span className="text-foreground">
                            {formatCompactCount(move.games)}
                          </span>
                        </span>
                        <WdbBar
                          white={move.white}
                          draws={move.draws}
                          black={move.black}
                        />
                      </button>
                    );
                  })}
                </div>

                {(() => {
                  const { wPct, dPct, bPct } = getWdbPercentages(
                    currentPayload.total.white,
                    currentPayload.total.draws,
                    currentPayload.total.black,
                  );
                  const sumLabel = t("summaryRow", {
                    games: currentPayload.total.games.toLocaleString(),
                    white: wPct,
                    draws: dPct,
                    black: bPct,
                  });

                  return (
                    <div
                      aria-label={sumLabel}
                      title={sumLabel}
                      className="grid shrink-0 grid-cols-[minmax(2.6rem,auto)_minmax(4.4rem,auto)_1fr] items-center gap-2 border-t border-border bg-surface-elevated/60 px-3 py-1.5"
                    >
                      <span className="font-mono text-xs font-semibold text-foreground-muted">
                        Σ
                      </span>
                      <span className="flex items-baseline justify-end gap-1 font-mono text-[11px] tabular-nums">
                        <span className="text-foreground-muted">100%</span>
                        <span className="font-semibold text-foreground">
                          {formatCompactCount(currentPayload.total.games)}
                        </span>
                      </span>
                      <WdbBar
                        white={currentPayload.total.white}
                        draws={currentPayload.total.draws}
                        black={currentPayload.total.black}
                      />
                    </div>
                  );
                })()}
              </>
            )}
        </div>
      )}
    </Card>
  );
}
