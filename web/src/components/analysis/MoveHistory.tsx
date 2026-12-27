"use client";

import { useEffect, useMemo, useRef } from "react";
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { ClassificationGlyph } from "@/components/board/MoveBadgeOverlay";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { MoveEntry } from "@/lib/chess/pgn";
import type { MoveClassification } from "@/lib/review/types";
import { cn } from "@/lib/utils";

interface MoveRow {
  number: number;
  white?: MoveEntry;
  black?: MoveEntry;
}

function buildMoveRows(initialFen: string, moves: MoveEntry[]): MoveRow[] {
  if (moves.length === 0) return [];
  const parts = initialFen.trim().split(/\s+/);
  const startsBlack = parts[1] === "b";
  const firstMoveNumber = Math.max(1, Number.parseInt(parts[5] ?? "1", 10) || 1);

  const rows: MoveRow[] = [];
  let idx = 0;

  if (startsBlack) {
    rows.push({
      number: firstMoveNumber,
      black: moves[0],
    });
    idx = 1;
  }

  let moveNumber = startsBlack ? firstMoveNumber + 1 : firstMoveNumber;
  while (idx < moves.length) {
    rows.push({
      number: moveNumber,
      white: moves[idx],
      black: moves[idx + 1],
    });
    idx += 2;
    moveNumber += 1;
  }

  return rows;
}

function getCurrentTurn(initialFen: string, currentPly: number): "w" | "b" {
  const startsBlack = initialFen.trim().split(/\s+/)[1] === "b";
  const isEven = currentPly % 2 === 0;
  if (startsBlack) return isEven ? "b" : "w";
  return isEven ? "w" : "b";
}

export interface MoveHistoryProps {
  initialFen: string;
  moves: MoveEntry[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
  showControls?: boolean;
  classifications?: Map<number, MoveClassification>;
  className?: string;
  scrollClassName?: string;
}

export function MoveHistory({
  initialFen,
  moves,
  currentPly,
  onSelectPly,
  showControls = true,
  classifications,
  className,
  scrollClassName,
}: MoveHistoryProps) {
  const t = useTranslations("MoveHistory");
  const activeMoveRef = useRef<HTMLButtonElement | null>(null);
  const atStart = currentPly === 0;
  const atEnd = currentPly >= moves.length;

  const rows = useMemo(
    () => buildMoveRows(initialFen, moves),
    [initialFen, moves],
  );
  const currentTurn = useMemo(
    () => getCurrentTurn(initialFen, currentPly),
    [initialFen, currentPly],
  );

  useEffect(() => {
    activeMoveRef.current?.scrollIntoView({ block: "nearest" });
  }, [currentPly, moves.length]);

  return (
    <Card className={cn("flex flex-col overflow-hidden", className)}>
      <CardHeader className="shrink-0 gap-2 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-xs font-medium text-foreground">
            {t("moves")}
          </span>
          <span
            className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-foreground-muted"
            title={currentTurn === "w" ? t("whiteToMove") : t("blackToMove")}
          >
            <span
              aria-hidden="true"
              className={cn(
                "h-2.5 w-2.5 rounded-full border border-border-strong",
                currentTurn === "w" ? "bg-[#f0eee9]" : "bg-[#1e2220]",
              )}
            />
            <span className="hidden sm:inline">
              {currentTurn === "w" ? t("whiteToMove") : t("blackToMove")}
            </span>
          </span>
        </div>
        <Badge>{t("ply", { current: currentPly, total: moves.length })}</Badge>
      </CardHeader>

      <CardContent
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-2.5 p-2.5",
          !showControls && "p-0",
        )}
      >
        {showControls && (
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="secondary"
              size="icon"
              onClick={() => onSelectPly(0)}
              disabled={atStart}
              aria-label={t("start")}
              title={t("start")}
            >
              <ChevronFirst className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              variant="secondary"
              size="icon"
              onClick={() => onSelectPly(currentPly - 1)}
              disabled={atStart}
              aria-label={t("previousMove")}
              title={t("previousMove")}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              variant="secondary"
              size="icon"
              onClick={() => onSelectPly(currentPly + 1)}
              disabled={atEnd}
              aria-label={t("nextMove")}
              title={t("nextMove")}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              variant="secondary"
              size="icon"
              onClick={() => onSelectPly(moves.length)}
              disabled={atEnd}
              aria-label={t("latestMove")}
              title={t("latestMove")}
            >
              <ChevronLast className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        )}

        <div
          className={cn(
            "min-h-0 overflow-y-auto text-xs",
            showControls
              ? "h-36 rounded-md border border-border bg-surface-elevated/60 p-1.5"
              : "flex-1 p-1.5",
            scrollClassName,
          )}
        >
          {rows.length === 0 ? (
            <p className="px-2 py-1.5 text-foreground-muted">
              {t("noMovesYet")}
            </p>
          ) : (
            <div className="flex flex-col gap-0.5">
              {rows.map((row) => (
                <div
                  key={row.number}
                  className="grid grid-cols-[2.25rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-1 rounded-sm px-1 py-0.5 odd:bg-surface-elevated/35"
                >
                  <span className="font-mono text-[11px] tabular-nums text-foreground-muted">
                    {row.number}.
                  </span>

                  {row.white ? (
                    <button
                      ref={
                        currentPly === row.white.ply ? activeMoveRef : undefined
                      }
                      type="button"
                      onClick={() => onSelectPly(row.white!.ply)}
                      aria-current={
                        currentPly === row.white.ply ? "step" : undefined
                      }
                      className={cn(
                        "flex cursor-pointer items-center gap-1 rounded-sm px-2 py-0.5 text-left font-mono text-xs leading-snug tabular-nums transition-colors outline-hidden focus-visible:ring-3 focus-visible:ring-accent/35",
                        currentPly === row.white.ply
                          ? "bg-accent font-semibold text-accent-foreground"
                          : "text-foreground hover:bg-surface-hover",
                      )}
                    >
                      <span className="min-w-0 truncate">{row.white.san}</span>
                      {classifications?.get(row.white.ply) && (
                        <ClassificationGlyph
                          classification={classifications.get(row.white.ply)!}
                          size={13}
                          className="ml-auto shrink-0"
                        />
                      )}
                    </button>
                  ) : (
                    <span className="px-2 py-0.5 font-mono text-xs text-foreground-muted/60">
                      …
                    </span>
                  )}

                  {row.black ? (
                    <button
                      ref={
                        currentPly === row.black.ply ? activeMoveRef : undefined
                      }
                      type="button"
                      onClick={() => onSelectPly(row.black!.ply)}
                      aria-current={
                        currentPly === row.black.ply ? "step" : undefined
                      }
                      className={cn(
                        "flex cursor-pointer items-center gap-1 rounded-sm px-2 py-0.5 text-left font-mono text-xs leading-snug tabular-nums transition-colors outline-hidden focus-visible:ring-3 focus-visible:ring-accent/35",
                        currentPly === row.black.ply
                          ? "bg-accent font-semibold text-accent-foreground"
                          : "text-foreground hover:bg-surface-hover",
                      )}
                    >
                      <span className="min-w-0 truncate">{row.black.san}</span>
                      {classifications?.get(row.black.ply) && (
                        <ClassificationGlyph
                          classification={classifications.get(row.black.ply)!}
                          size={13}
                          className="ml-auto shrink-0"
                        />
                      )}
                    </button>
                  ) : (
                    <span />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
