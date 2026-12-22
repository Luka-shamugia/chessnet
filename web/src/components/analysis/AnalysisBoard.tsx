"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { Color, Key } from "@lichess-org/chessground/types";
import { ImportPanel } from "@/components/analysis/ImportPanel";
import { MoveHistory } from "@/components/analysis/MoveHistory";
import { TablebasePanel } from "@/components/analysis/TablebasePanel";
import { ChessBoard } from "@/components/board/ChessBoard";
import { EvalBar } from "@/components/board/EvalBar";
import { useChessGame } from "@/hooks/useChessGame";
import { useStockfish } from "@/hooks/useStockfish";
import { useTablebase } from "@/hooks/useTablebase";
import { formatEval } from "@/lib/chess/eval";
import { STARTING_FEN, parseFen, parsePgn } from "@/lib/chess/pgn";

const ANALYSIS_STORAGE_KEY = "chessnet:analysis:v1";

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

export function AnalysisBoard() {
  const t = useTranslations("Analysis");
  const [orientation, setOrientation] = useState<Color>("white");
  const [resetCount, setResetCount] = useState(0);
  const [isRestored, setIsRestored] = useState(false);
  const hasRestoredRef = useRef(false);
  const skipNextSaveRef = useRef(false);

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

      hasRestoredRef.current = true;
      setIsRestored(true);
    });

    return () => {
      cancelled = true;
      hasRestoredRef.current = false;
    };
  }, [restoreState]);

  const evalInfo = useStockfish(currentFen);
  const tablebaseState = useTablebase(currentFen);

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

  const evalText = formatEval(evalInfo, {
    signedMate: true,
    decimals: 2,
    fallback: "...",
  });

  return (
    <section className="mx-auto grid max-w-5xl items-start gap-4 p-4 md:grid-cols-[minmax(0,560px)_1fr]">
      <div className="grid grid-cols-[2rem_minmax(0,1fr)] items-stretch gap-2 self-start">
        <div className="relative min-h-0">
          <div className="absolute inset-0">
            <EvalBar
              evalInfo={evalInfo}
              orientation={orientation}
              turn={turn}
            />
          </div>
        </div>
        {isRestored ? (
          <ChessBoard
            key={resetCount}
            fen={currentFen}
            orientation={orientation}
            turnColor={turnColor}
            lastMove={lastMove}
            dests={dests}
            check={checkColor}
            onMove={handleMove}
          />
        ) : (
          <div
            className="relative aspect-square w-full self-start rounded bg-surface"
            aria-hidden="true"
          />
        )}
      </div>

      <aside className="flex min-w-0 flex-col gap-3 rounded border p-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b pb-2">
          <span className="tabular-nums">
            {t("evalLabel")} <strong>{evalText}</strong> (
            {t("depth", { depth: evalInfo.depth })})
          </span>
          <span className="tabular-nums">
            {t("bestLabel")} <strong>{evalInfo.bestMove ?? "-"}</strong>
          </span>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleFlip}
            className="rounded border px-3 py-1"
          >
            {t("flip")}
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="rounded border px-3 py-1"
          >
            {t("reset")}
          </button>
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

        <MoveHistory
          initialFen={initialFen}
          moves={moves}
          currentPly={currentPly}
          onSelectPly={goToPly}
        />

        <TablebasePanel state={tablebaseState} onSelectMove={playUci} />
      </aside>
    </section>
  );
}
