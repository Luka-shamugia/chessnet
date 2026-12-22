"use client";

import { useCallback, useState } from "react";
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

export function AnalysisBoard() {
  const [orientation, setOrientation] = useState<Color>("white");
  const [resetCount, setResetCount] = useState(0);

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
  } = useChessGame();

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
        <ChessBoard
          fen={currentFen}
          orientation={orientation}
          turnColor={turnColor}
          lastMove={lastMove}
          dests={dests}
          check={checkColor}
          onMove={handleMove}
        />
      </div>

      <aside className="flex min-w-0 flex-col gap-3 rounded border p-3 text-sm">
        <div className="flex items-center justify-between border-b pb-2">
          <span className="tabular-nums">
            Eval: <strong>{evalText}</strong> (d{evalInfo.depth})
          </span>
          <span className="tabular-nums">
            Best: <strong>{evalInfo.bestMove ?? "-"}</strong>
          </span>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleFlip}
            className="rounded border px-3 py-1"
          >
            Flip
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="rounded border px-3 py-1"
          >
            Reset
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
