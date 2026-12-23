"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { TablebaseState } from "@/hooks/useTablebase";
import {
  invertCategory,
  type TablebaseCategory,
  type TablebaseMove,
  type TablebaseResult,
} from "@/lib/chess/tablebase";
import { cn } from "@/lib/utils";

export interface TablebasePanelProps {
  state: TablebaseState;
  onSelectMove: (uci: string) => void;
}

const MAX_VISIBLE_MOVES = 8;

function categoryColor(category: TablebaseCategory): string {
  switch (category) {
    case "win":
    case "maybe-win":
    case "cursed-win":
      return "text-success";
    case "loss":
    case "maybe-loss":
    case "blessed-loss":
      return "text-danger";
    default:
      return "text-foreground-muted";
  }
}

function formatDistance(dtm: number | null, dtz: number | null): string {
  const parts: string[] = [];
  if (dtm !== null) parts.push(`DTM ${Math.abs(dtm)}`);
  if (dtz !== null) parts.push(`DTZ ${Math.abs(dtz)}`);
  return parts.join(" · ");
}

function getMoveSummary(
  move: TablebaseMove,
  t: ReturnType<typeof useTranslations<"Tablebase">>,
): {
  label: string;
  color: string;
} {
  if (move.checkmate) {
    return { label: t("categories.checkmate"), color: "text-success" };
  }
  if (move.stalemate) {
    return { label: t("categories.stalemate"), color: "text-foreground-muted" };
  }
  if (move.insufficient_material) {
    return { label: t("categories.draw"), color: "text-foreground-muted" };
  }
  const cat = invertCategory(move.category);
  return { label: t(`categories.${cat}`), color: categoryColor(cat) };
}

function getPositionSummary(
  result: TablebaseResult,
  t: ReturnType<typeof useTranslations<"Tablebase">>,
): {
  label: string;
  color: string;
} {
  if (result.checkmate) {
    return { label: t("checkmated"), color: "text-danger" };
  }
  if (result.stalemate) {
    return { label: t("categories.stalemate"), color: "text-foreground-muted" };
  }
  if (result.insufficient_material) {
    return {
      label: t("insufficientMaterial"),
      color: "text-foreground-muted",
    };
  }
  return {
    label: t(`categories.${result.category}`),
    color: categoryColor(result.category),
  };
}

export function TablebasePanel({ state, onSelectMove }: TablebasePanelProps) {
  const t = useTranslations("Tablebase");

  if (state.status === "ineligible") {
    return null;
  }

  const summary =
    state.status === "ready" ? getPositionSummary(state.data, t) : null;
  const distance =
    state.status === "ready"
      ? formatDistance(state.data.dtm, state.data.dtz)
      : "";

  return (
    <Card className="shrink-0">
      <CardHeader className="py-2">
        <span className="text-xs font-medium text-foreground">
          {t("title")}
        </span>
        <Badge>{t("pieceCount", { count: state.pieces })}</Badge>
      </CardHeader>

      <CardContent className="max-h-44 overflow-y-auto p-3 text-xs">
        {state.status === "loading" && (
          <p className="text-foreground-muted">{t("loading")}</p>
        )}

        {state.status === "unavailable" && (
          <p className="text-foreground-muted">{t("unavailable")}</p>
        )}

        {state.status === "ready" && summary && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-1.5">
              <strong className={cn("font-semibold", summary.color)}>
                {summary.label}
              </strong>
              {distance && (
                <span className="font-mono text-[11px] tabular-nums text-foreground-muted">
                  {distance}
                </span>
              )}
            </div>

            {state.data.moves.length === 0 ? (
              <p className="text-foreground-muted">{t("noLegalMoves")}</p>
            ) : (
              <div className="flex flex-col gap-1">
                {state.data.moves.slice(0, MAX_VISIBLE_MOVES).map((move) => {
                  const moveSummary = getMoveSummary(move, t);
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
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-md border border-border bg-surface-elevated/60 px-2.5 py-1.5 text-left transition-colors outline-hidden hover:border-border-strong hover:bg-surface-hover focus-visible:ring-3 focus-visible:ring-accent/35"
                    >
                      <span className="font-mono font-semibold text-foreground">
                        {move.san}
                      </span>
                      <span className="flex items-center gap-2 tabular-nums">
                        <span className={cn("font-medium", moveSummary.color)}>
                          {moveSummary.label}
                        </span>
                        {moveDistance && (
                          <span className="font-mono text-[11px] text-foreground-muted">
                            {moveDistance}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
