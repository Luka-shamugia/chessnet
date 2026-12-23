"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Color, Key } from "@lichess-org/chessground/types";
import {
  ArrowLeftRight,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { EngineCard } from "@/components/analysis/EngineCard";
import { ImportPanel } from "@/components/analysis/ImportPanel";
import { MoveHistory } from "@/components/analysis/MoveHistory";
import { OpeningExplorer } from "@/components/analysis/OpeningExplorer";
import { TablebasePanel } from "@/components/analysis/TablebasePanel";
import { ChessBoard } from "@/components/board/ChessBoard";
import { EvalBar } from "@/components/board/EvalBar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useBoardSize } from "@/hooks/useBoardSize";
import { useChessGame } from "@/hooks/useChessGame";
import { useStockfish } from "@/hooks/useStockfish";
import { useTablebase } from "@/hooks/useTablebase";
import { STARTING_FEN, parseFen, parsePgn } from "@/lib/chess/pgn";
import { countPieces } from "@/lib/chess/tablebase";

const ANALYSIS_STORAGE_KEY = "chessnet:analysis:v1";
const ENGINE_ENABLED_STORAGE_KEY = "chessnet:engineEnabled:v1";
const MULTI_PV_STORAGE_KEY = "chessnet:analysisMultiPv:v1";

interface SavedAnalysisState {
  pgn: string;
  startFen: string;
  currentPly: number;
  orientation: Color;
}

function readAnalysisState(): SavedAnalysisState | null {
  try {
    const raw = window.sessionStorage.getItem(ANALYSIS_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const data = parsed as Record<string, unknown>;
    const pgn = typeof data.pgn === "string" ? data.pgn : "";
    const startFen =
      typeof data.startFen === "string" ? data.startFen : STARTING_FEN;
    const currentPly =
      typeof data.currentPly === "number" && Number.isFinite(data.currentPly)
        ? Math.floor(data.currentPly)
        : 0;
    const orientation: Color =
      data.orientation === "black" ? "black" : "white";
    return { pgn, startFen, currentPly, orientation };
  } catch {
    return null;
  }
}

function writeAnalysisState(state: SavedAnalysisState): void {
  try {
    window.sessionStorage.setItem(ANALYSIS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or access errors.
  }
}

function clearAnalysisState(): void {
  try {
    window.sessionStorage.removeItem(ANALYSIS_STORAGE_KEY);
  } catch {
    // Ignore storage access errors.
  }
}

function readStoredEngineEnabled(): boolean | null {
  try {
    const raw = window.localStorage.getItem(ENGINE_ENABLED_STORAGE_KEY);
    if (raw === "true") return true;
    if (raw === "false") return false;
    return null;
  } catch {
    return null;
  }
}

function writeStoredEngineEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(ENGINE_ENABLED_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage errors.
  }
}

function readStoredMultiPv(): 1 | 3 | null {
  try {
    const raw = window.localStorage.getItem(MULTI_PV_STORAGE_KEY);
    if (raw === "1") return 1;
    if (raw === "3") return 3;
    return null;
  } catch {
    return null;
  }
}

function writeStoredMultiPv(count: 1 | 3): void {
  try {
    window.localStorage.setItem(MULTI_PV_STORAGE_KEY, String(count));
  } catch {
    // Ignore storage errors.
  }
}

export function AnalysisBoard() {
  const t = useTranslations("Analysis");
  const tMoves = useTranslations("MoveHistory");

  const [orientation, setOrientation] = useState<Color>("white");
  const [resetCount, setResetCount] = useState(0);
  const [isRestored, setIsRestored] = useState(false);
  const [engineEnabled, setEngineEnabled] = useState(true);
  const [multiPv, setMultiPv] = useState<1 | 3>(1);

  const hasRestoredRef = useRef(false);
  const skipNextSaveRef = useRef(false);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    startSize: number;
    rafId: number | null;
  } | null>(null);

  const { boardSize, isSizeRestored, setBoardSize, resetSize } = useBoardSize();

  const {
    initialFen,
    moves,
    currentPly,
    currentFen,
    turn,
    turnColor,
    checkColor,
    dests,
    lastMove,
    importError,
    makeMove,
    playUci,
    goToPly,
    loadFen,
    loadPgn,
    reset,
    getPgn,
    clearError,
    restoreState,
  } = useChessGame();

  useEffect(() => {
    if (!hasRestoredRef.current) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }

    const isPristine =
      initialFen === STARTING_FEN &&
      moves.length === 0 &&
      currentPly === 0 &&
      orientation === "white";

    if (isPristine) {
      clearAnalysisState();
      return;
    }

    writeAnalysisState({
      pgn: getPgn(),
      startFen: initialFen,
      currentPly,
      orientation,
    });
  }, [initialFen, moves, currentPly, orientation, getPgn]);

  useEffect(() => {
    let cancelled = false;

    queueMicrotask(() => {
      if (cancelled) return;

      const saved = readAnalysisState();
      if (saved) {
        const parsedPgn = saved.pgn.trim() ? parsePgn(saved.pgn) : null;
        if (parsedPgn && parsedPgn.ok && parsedPgn.data.moves.length > 0) {
          restoreState({
            initialFen: parsedPgn.data.initialFen,
            moves: parsedPgn.data.moves,
            ply: saved.currentPly,
          });
          setOrientation(saved.orientation);
        } else {
          const parsedFen = parseFen(saved.startFen);
          if (parsedFen.ok) {
            restoreState({
              initialFen: parsedFen.data.initialFen,
              moves: [],
              ply: 0,
            });
            setOrientation(saved.orientation);
          }
        }
      }

      const storedEnabled = readStoredEngineEnabled();
      if (storedEnabled !== null) setEngineEnabled(storedEnabled);

      const storedMultiPv = readStoredMultiPv();
      if (storedMultiPv !== null) setMultiPv(storedMultiPv);

      hasRestoredRef.current = true;
      setIsRestored(true);
    });

    return () => {
      cancelled = true;
      hasRestoredRef.current = false;
    };
  }, [restoreState]);

  const handleToggleEngine = useCallback(() => {
    setEngineEnabled((prev) => {
      const next = !prev;
      writeStoredEngineEnabled(next);
      return next;
    });
  }, []);

  const handleChangeMultiPv = useCallback((count: 1 | 3) => {
    setMultiPv(count);
    writeStoredMultiPv(count);
  }, []);

  // Keyboard shortcut: Z toggles Stockfish engine (ignored inside editable fields).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
      if (e.key.toLowerCase() !== "z") return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      handleToggleEngine();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleToggleEngine]);

  // Gate Stockfish until preferences restore so persisted OFF never spawns WASM.
  const analysis = useStockfish(isRestored ? currentFen : null, {
    enabled: isRestored && engineEnabled,
    multiPv,
  });

  const tablebaseState = useTablebase(currentFen);
  const pieceCount = useMemo(() => countPieces(currentFen), [currentFen]);

  const bestMoveShapes = useMemo<DrawShape[]>(() => {
    if (!engineEnabled || !analysis.bestMove || analysis.bestMove.length < 4) {
      return [];
    }
    const orig = analysis.bestMove.slice(0, 2) as Key;
    const dest = analysis.bestMove.slice(2, 4) as Key;
    return [{ orig, dest, brush: "green" }];
  }, [engineEnabled, analysis.bestMove]);

  const handleMove = useCallback(
    (from: Key, to: Key) => Boolean(makeMove(from, to)),
    [makeMove],
  );

  const handleFlip = () => {
    setOrientation((prev) => (prev === "white" ? "black" : "white"));
  };

  const handleReset = () => {
    skipNextSaveRef.current = true;
    clearAnalysisState();
    reset();
    setResetCount((count) => count + 1);
  };

  const handleResizePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startSize: boardSize,
      rafId: null,
    };
  };

  const handleResizePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = Math.round(
      (e.clientX - drag.startX + (e.clientY - drag.startY)) / 2,
    );
    const nextSize = drag.startSize + delta;
    if (drag.rafId !== null) cancelAnimationFrame(drag.rafId);
    drag.rafId = requestAnimationFrame(() => {
      if (dragRef.current) {
        dragRef.current.rafId = null;
      }
      setBoardSize(nextSize);
    });
  };

  const handleResizePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.rafId !== null) {
      cancelAnimationFrame(drag.rafId);
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
  };

  const ready = isRestored && isSizeRestored;
  const atStart = currentPly === 0;
  const atEnd = currentPly >= moves.length;

  return (
    <section
      style={{ "--board-size": `${boardSize}px` } as CSSProperties}
      className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 py-4 sm:px-6 lg:flex-row lg:items-start lg:justify-center"
    >
      {/* Left column: EvalBar + Resizable Board + Collapsed Importer */}
      <div className="flex w-full shrink-0 flex-col gap-3 lg:w-[calc(var(--board-size)+2.375rem)]">
        <div className="mx-auto grid w-full max-w-[min(100%,calc(100dvh-11rem))] grid-cols-[1.75rem_minmax(0,1fr)] items-stretch gap-2.5 self-start lg:mx-0 lg:h-[var(--board-size)] lg:w-full lg:max-w-none lg:grid-cols-[1.75rem_var(--board-size)]">
          <div className="relative min-h-0">
            <div className="absolute inset-0">
              <EvalBar
                evalInfo={analysis}
                orientation={orientation}
                turn={turn}
                enabled={engineEnabled}
              />
            </div>
          </div>

          <div className="relative aspect-square w-full self-start lg:h-[var(--board-size)] lg:w-[var(--board-size)]">
            {ready ? (
              <ChessBoard
                key={resetCount}
                fen={currentFen}
                orientation={orientation}
                turnColor={turnColor}
                lastMove={lastMove}
                dests={dests}
                check={checkColor}
                autoShapes={bestMoveShapes}
                onMove={handleMove}
              />
            ) : (
              <div
                className="relative aspect-square w-full rounded-md border border-border bg-surface-elevated"
                aria-hidden="true"
              />
            )}

            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label={t("resizeBoard")}
              title={t("resizeBoard")}
              onPointerDown={handleResizePointerDown}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerEnd}
              onPointerCancel={handleResizePointerEnd}
              onDoubleClick={resetSize}
              className="group absolute -right-2 -bottom-2 z-20 hidden h-5 w-5 cursor-nwse-resize items-end justify-end p-0.5 select-none touch-none lg:flex"
            >
              <svg
                viewBox="0 0 12 12"
                aria-hidden="true"
                className="h-3 w-3 text-foreground-muted/65 transition-colors group-hover:text-foreground"
              >
                <path
                  d="M11 3L3 11M11 7L7 11M11 10.5L10.5 11"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </div>
          </div>
        </div>

        <ImportPanel
          key={resetCount}
          currentFen={currentFen}
          error={importError}
          onLoadFen={loadFen}
          onLoadPgn={loadPgn}
          onGetPgn={getPgn}
          onClearError={clearError}
        />
      </div>

      {/* Right column: Engine → Syzygy (<=7) → Explorer → Move History → Toolbar */}
      <aside className="flex w-full min-w-0 flex-col gap-3 lg:max-h-[calc(100dvh-5.5rem)] lg:w-auto lg:max-w-[420px] lg:min-w-[320px] lg:flex-1">
        <EngineCard
          enabled={engineEnabled}
          multiPv={multiPv}
          analysis={analysis}
          onToggleEnabled={handleToggleEngine}
          onChangeMultiPv={handleChangeMultiPv}
          onSelectMove={playUci}
        />

        <TablebasePanel state={tablebaseState} onSelectMove={playUci} />

        <OpeningExplorer
          fen={currentFen}
          pieceCount={pieceCount}
          onSelectMove={playUci}
        />

        <MoveHistory
          initialFen={initialFen}
          moves={moves}
          currentPly={currentPly}
          onSelectPly={goToPly}
          showControls={false}
          className="min-h-[160px] flex-1"
        />

        <Card className="shrink-0 p-1.5">
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1">
              <Button
                variant="secondary"
                size="icon"
                onClick={() => goToPly(0)}
                disabled={atStart}
                aria-label={tMoves("start")}
                title={tMoves("start")}
              >
                <ChevronFirst className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                variant="secondary"
                size="icon"
                onClick={() => goToPly(currentPly - 1)}
                disabled={atStart}
                aria-label={tMoves("previousMove")}
                title={tMoves("previousMove")}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                variant="secondary"
                size="icon"
                onClick={() => goToPly(currentPly + 1)}
                disabled={atEnd}
                aria-label={tMoves("nextMove")}
                title={tMoves("nextMove")}
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                variant="secondary"
                size="icon"
                onClick={() => goToPly(moves.length)}
                disabled={atEnd}
                aria-label={tMoves("latestMove")}
                title={tMoves("latestMove")}
              >
                <ChevronLast className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>

            <div className="flex items-center gap-1">
              <Button
                variant="secondary"
                size="icon"
                onClick={handleFlip}
                aria-label={t("flip")}
                title={t("flip")}
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                variant="secondary"
                size="icon"
                onClick={handleReset}
                aria-label={t("reset")}
                title={t("reset")}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </Card>
      </aside>
    </section>
  );
}
