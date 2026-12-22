"use client";

import { formatMovePrefix } from "@/lib/chess/board";
import type { MoveEntry } from "@/lib/chess/pgn";

export interface MoveHistoryProps {
  initialFen: string;
  moves: MoveEntry[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

export function MoveHistory({
  initialFen,
  moves,
  currentPly,
  onSelectPly,
}: MoveHistoryProps) {
  const atStart = currentPly === 0;
  const atEnd = currentPly >= moves.length;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onSelectPly(0)}
          disabled={atStart}
          aria-label="Start"
          className="rounded border px-2 py-1 text-xs disabled:opacity-40"
        >
          |&lt;
        </button>
        <button
          type="button"
          onClick={() => onSelectPly(currentPly - 1)}
          disabled={atStart}
          aria-label="Previous move"
          className="rounded border px-2 py-1 text-xs disabled:opacity-40"
        >
          &lt;
        </button>
        <button
          type="button"
          onClick={() => onSelectPly(currentPly + 1)}
          disabled={atEnd}
          aria-label="Next move"
          className="rounded border px-2 py-1 text-xs disabled:opacity-40"
        >
          &gt;
        </button>
        <button
          type="button"
          onClick={() => onSelectPly(moves.length)}
          disabled={atEnd}
          aria-label="Latest move"
          className="rounded border px-2 py-1 text-xs disabled:opacity-40"
        >
          &gt;|
        </button>
        <span className="ml-auto text-xs tabular-nums opacity-70">
          Ply {currentPly}/{moves.length}
        </span>
      </div>

      <div className="h-32 overflow-auto rounded border p-2 text-xs">
        <div className="mb-1 font-medium">Moves</div>
        {moves.length === 0 ? (
          <span className="opacity-60">No moves yet</span>
        ) : (
          <div className="flex flex-wrap gap-x-1 gap-y-1">
            {moves.map((entry, idx) => {
              const isActive = currentPly === entry.ply;
              return (
                <span
                  key={`${entry.ply}-${entry.san}`}
                  className="inline-flex items-baseline gap-0.5"
                >
                  <span className="opacity-60">
                    {formatMovePrefix(initialFen, idx)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectPly(entry.ply)}
                    aria-current={isActive ? "step" : undefined}
                    className={`rounded px-1 py-0.5 ${
                      isActive
                        ? "bg-neutral-900 font-semibold text-white"
                        : "hover:bg-neutral-200"
                    }`}
                  >
                    {entry.san}
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
