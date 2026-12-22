"use client";

import type { TablebaseState } from "@/hooks/useTablebase";
import {
  invertCategory,
  type TablebaseCategory,
  type TablebaseMove,
  type TablebaseResult,
} from "@/lib/chess/tablebase";

export interface TablebasePanelProps {
  state: TablebaseState;
  onSelectMove: (uci: string) => void;
}

const MAX_VISIBLE_MOVES = 8;

const CATEGORY_LABELS: Record<TablebaseCategory, string> = {
  win: "Win",
  "maybe-win": "Maybe win",
  "cursed-win": "Cursed win",
  draw: "Draw",
  "blessed-loss": "Blessed loss",
  "maybe-loss": "Maybe loss",
  loss: "Loss",
  unknown: "Unknown",
  checkmate: "Checkmate",
  stalemate: "Stalemate",
};

function categoryColor(category: TablebaseCategory): string {
  switch (category) {
    case "win":
    case "maybe-win":
    case "cursed-win":
      return "text-emerald-700";
    case "loss":
    case "maybe-loss":
    case "blessed-loss":
      return "text-red-700";
    default:
      return "text-neutral-600";
  }
}

function formatDistance(dtm: number | null, dtz: number | null): string {
  const parts: string[] = [];
  if (dtm !== null) parts.push(`DTM ${Math.abs(dtm)}`);
  if (dtz !== null) parts.push(`DTZ ${Math.abs(dtz)}`);
  return parts.join(" · ");
}

function getMoveSummary(move: TablebaseMove): {
  label: string;
  color: string;
} {
  if (move.checkmate) return { label: "Checkmate", color: "text-emerald-700" };
  if (move.stalemate) return { label: "Stalemate", color: "text-neutral-600" };
  if (move.insufficient_material) {
    return { label: "Draw", color: "text-neutral-600" };
  }
  const cat = invertCategory(move.category);
  return { label: CATEGORY_LABELS[cat], color: categoryColor(cat) };
}

function getPositionSummary(result: TablebaseResult): {
  label: string;
  color: string;
} {
  if (result.checkmate) return { label: "Checkmated", color: "text-red-700" };
  if (result.stalemate)
    return { label: "Stalemate", color: "text-neutral-600" };
  if (result.insufficient_material) {
    return { label: "Insufficient material", color: "text-neutral-600" };
  }
  return {
    label: CATEGORY_LABELS[result.category],
    color: categoryColor(result.category),
  };
}

function getIneligibleMessage(
  reason: "too-many-pieces" | "castling-rights" | "invalid",
): string {
  switch (reason) {
    case "too-many-pieces":
      return "Available when 7 or fewer pieces remain.";
    case "castling-rights":
      return "Clear castling rights to query tablebase.";
    case "invalid":
      return "Position not eligible for tablebase.";
  }
}

export function TablebasePanel({ state, onSelectMove }: TablebasePanelProps) {
  const summary =
    state.status === "ready" ? getPositionSummary(state.data) : null;
  const distance =
    state.status === "ready"
      ? formatDistance(state.data.dtm, state.data.dtz)
      : "";

  return (
    <div className="rounded border p-2 text-xs">
      <div className="mb-1 flex items-center justify-between">
        <span className="font-medium">Syzygy Tablebase</span>
        <span className="tabular-nums opacity-60">{state.pieces} pieces</span>
      </div>

      <div className="h-44 overflow-auto">
        {state.status === "ineligible" && (
          <p className="opacity-60">{getIneligibleMessage(state.reason)}</p>
        )}

        {state.status === "loading" && (
          <p className="opacity-60">Querying Lichess tablebase...</p>
        )}

        {state.status === "unavailable" && (
          <p className="opacity-60">Tablebase unavailable for this position.</p>
        )}

        {state.status === "ready" && summary && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between border-b pb-1">
              <strong className={summary.color}>{summary.label}</strong>
              <span className="tabular-nums opacity-70">{distance}</span>
            </div>

            {state.data.moves.length === 0 ? (
              <p className="opacity-60">No legal moves.</p>
            ) : (
              <div className="flex flex-col gap-1">
                {state.data.moves.slice(0, MAX_VISIBLE_MOVES).map((move) => {
                  const moveSummary = getMoveSummary(move);
                  const moveDistance =
                    move.dtm !== null
                      ? `DTM ${Math.abs(move.dtm)}`
                      : move.dtz !== null
                        ? `DTZ ${Math.abs(move.dtz)}`
                        : null;

                  return (
                    <button
                      key={move.uci}
                      type="button"
                      onClick={() => onSelectMove(move.uci)}
                      className="flex items-center justify-between rounded border px-2 py-1 text-left hover:bg-neutral-100"
                    >
                      <span className="font-medium">{move.san}</span>
                      <span className="flex items-center gap-2 tabular-nums">
                        <span className={moveSummary.color}>
                          {moveSummary.label}
                        </span>
                        {moveDistance && (
                          <span className="opacity-60">{moveDistance}</span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
