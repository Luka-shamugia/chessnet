"use client";

import {
  CheckCircle2,
  Eye,
  Lightbulb,
  Loader2,
  RotateCcw,
  SkipForward,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { formatNormalizedEval } from "@/lib/review/scoring";
import type { RetryEvalResult, ReviewedMove } from "@/lib/review/types";
import { cn } from "@/lib/utils";

export type RetrySideFilter = "both" | "w" | "b";

export type RetryPhase =
  | "awaiting"
  | "evaluating"
  | "solved"
  | "wrong"
  | "revealed"
  | "complete";

export interface RetryDrillState {
  filter: RetrySideFilter;
  queue: ReviewedMove[];
  index: number;
  solvedPlies: number[];
  phase: RetryPhase;
  hintShown: boolean;
  lastAttempt: RetryEvalResult | null;
}

export interface RetryMistakesModeProps {
  drill: RetryDrillState;
  onChangeFilter: (filter: RetrySideFilter) => void;
  onTryAgain: () => void;
  onShowHint: () => void;
  onShowBest: () => void;
  onShowRefutation: () => void;
  onNext: () => void;
  onRestart: () => void;
  onExit: () => void;
}

export function RetryMistakesMode({
  drill,
  onChangeFilter,
  onTryAgain,
  onShowHint,
  onShowBest,
  onShowRefutation,
  onNext,
  onRestart,
  onExit,
}: RetryMistakesModeProps) {
  const t = useTranslations("Review.retry");
  const tReview = useTranslations("Review");

  const currentMove = drill.queue[drill.index] ?? null;
  const totalCount = drill.queue.length;
  const solvedCount = drill.solvedPlies.length;

  return (
    <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <CardHeader className="shrink-0 gap-2 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span className="truncate text-xs font-semibold text-foreground">
            {t("title")}
          </span>
        </div>
        <Button
          variant="ghost"
          size="compact"
          onClick={onExit}
          aria-label={t("exit")}
          title={t("exit")}
          className="h-7 px-2 text-xs"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          {t("exit")}
        </Button>
      </CardHeader>

      <CardContent className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 text-xs">
        {/* Side filter */}
        <div
          role="group"
          aria-label={t("filterLabel")}
          className="grid grid-cols-3 gap-1 rounded-md border border-border bg-surface-elevated p-0.5"
        >
          {(["both", "w", "b"] as const).map((side) => {
            const active = drill.filter === side;
            return (
              <button
                key={side}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeFilter(side)}
                className={cn(
                  "cursor-pointer rounded-[4px] px-2 py-1 text-[11px] leading-tight font-medium transition-colors outline-hidden focus-visible:ring-3 focus-visible:ring-accent/35",
                  active
                    ? "bg-surface text-foreground shadow-xs"
                    : "text-foreground-muted hover:text-foreground",
                )}
              >
                {side === "both"
                  ? t("filterBoth")
                  : side === "w"
                    ? tReview("white")
                    : tReview("black")}
              </button>
            );
          })}
        </div>

        {/* Empty state */}
        {totalCount === 0 && (
          <div className="flex flex-col items-center gap-3 rounded-md border border-border bg-surface-elevated/60 px-3 py-6 text-center">
            <CheckCircle2 className="h-6 w-6 text-success" aria-hidden="true" />
            <p className="text-foreground-muted">{t("noMistakes")}</p>
            <Button variant="secondary" size="compact" onClick={onExit}>
              {t("exit")}
            </Button>
          </div>
        )}

        {/* Completed summary */}
        {totalCount > 0 && drill.phase === "complete" && (
          <div className="flex flex-col items-center gap-3 rounded-md border border-success/30 bg-success-subtle px-3 py-5 text-center">
            <CheckCircle2 className="h-7 w-7 text-success" aria-hidden="true" />
            <div className="text-sm font-semibold text-foreground">
              {t("completeTitle")}
            </div>
            <p className="font-mono text-xs tabular-nums text-foreground-muted">
              {t("scoreSummary", { solved: solvedCount, total: totalCount })}
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <Button variant="primary" size="compact" onClick={onRestart}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                {t("restart")}
              </Button>
              <Button variant="secondary" size="compact" onClick={onExit}>
                {t("exit")}
              </Button>
            </div>
          </div>
        )}

        {/* Active drill */}
        {totalCount > 0 && drill.phase !== "complete" && currentMove && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-elevated/60 px-2.5 py-2">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-2.5 w-2.5 rounded-full border border-border-strong",
                    currentMove.mover === "w" ? "bg-[#f0eee9]" : "bg-[#1e2220]",
                  )}
                />
                <span className="font-medium text-foreground">
                  {t("movePrompt", {
                    move: `${currentMove.moveNumber}${currentMove.mover === "w" ? "." : "..."}`,
                  })}
                </span>
              </div>
              <Badge>
                {t("progress", { current: drill.index + 1, total: totalCount })}
              </Badge>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] text-foreground-muted">
              <span>
                {currentMove.mover === "w"
                  ? t("whiteToFind")
                  : t("blackToFind")}
              </span>
              <span className="font-mono tabular-nums">
                {t("solvedCounter", { solved: solvedCount, total: totalCount })}
              </span>
            </div>

            {drill.phase === "awaiting" && (
              <p className="rounded-md border border-border bg-surface-elevated/40 px-2.5 py-2 text-xs leading-relaxed text-foreground-muted">
                {drill.hintShown ? t("hintActive") : t("instructions")}
              </p>
            )}

            {drill.phase === "evaluating" && (
              <div className="flex items-center gap-2 rounded-md border border-border bg-surface-elevated/60 px-2.5 py-2 text-xs text-foreground-muted">
                <Loader2
                  className="h-3.5 w-3.5 shrink-0 animate-spin text-accent"
                  aria-hidden="true"
                />
                <span>{t("evaluating")}</span>
              </div>
            )}

            {drill.phase === "solved" && drill.lastAttempt && (
              <div className="flex flex-col gap-1.5 rounded-md border border-success/35 bg-success-subtle px-2.5 py-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-success">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t("solved")}</span>
                </div>
                <div className="font-mono text-[11px] tabular-nums text-foreground">
                  {drill.lastAttempt.san} ·{" "}
                  {t("accuracyShort", {
                    value: drill.lastAttempt.moveAccuracy.toFixed(1),
                  })}{" "}
                  · {formatNormalizedEval(drill.lastAttempt.evalAfter)}
                </div>
              </div>
            )}

            {drill.phase === "wrong" && drill.lastAttempt && (
              <div className="flex flex-col gap-1.5 rounded-md border border-danger/35 bg-danger-subtle px-2.5 py-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-danger">
                  <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{t("notBest")}</span>
                </div>
                <div className="font-mono text-[11px] tabular-nums text-foreground">
                  {t("wrongDetail", {
                    move: drill.lastAttempt.san,
                    loss: Math.round(drill.lastAttempt.deltaWinPct),
                  })}
                </div>
              </div>
            )}

            {drill.phase === "revealed" && (
              <div className="flex flex-col gap-1.5 rounded-md border border-border-strong bg-surface-elevated px-2.5 py-2 text-xs">
                <div className="font-semibold text-foreground">
                  {t("solutionRevealed", {
                    move: currentMove.bestMoveSan ?? "-",
                  })}
                </div>
                <div className="font-mono text-[11px] text-foreground-muted">
                  {t("gamePlayed", { move: currentMove.san })}
                </div>
              </div>
            )}

            {/* Action buttons */}
            <div className="flex flex-wrap gap-2 pt-1">
              {drill.phase === "awaiting" && (
                <>
                  <Button
                    variant="secondary"
                    size="compact"
                    onClick={onShowHint}
                    disabled={drill.hintShown || !currentMove.bestMoveUci}
                  >
                    <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("hint")}
                  </Button>
                  <Button
                    variant="secondary"
                    size="compact"
                    onClick={onShowBest}
                    disabled={!currentMove.bestMoveUci}
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("showBest")}
                  </Button>
                </>
              )}

              {drill.phase === "wrong" && (
                <>
                  <Button variant="primary" size="compact" onClick={onTryAgain}>
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("tryAgain")}
                  </Button>
                  <Button
                    variant="secondary"
                    size="compact"
                    onClick={onShowHint}
                    disabled={drill.hintShown || !currentMove.bestMoveUci}
                  >
                    <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("hint")}
                  </Button>
                  <Button
                    variant="secondary"
                    size="compact"
                    onClick={onShowBest}
                    disabled={!currentMove.bestMoveUci}
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("showBest")}
                  </Button>
                  {currentMove.refutationLineUci.length > 0 && (
                    <Button
                      variant="ghost"
                      size="compact"
                      onClick={onShowRefutation}
                    >
                      {t("showRefutation")}
                    </Button>
                  )}
                </>
              )}

              {(drill.phase === "solved" || drill.phase === "revealed") && (
                <>
                  <Button variant="primary" size="compact" onClick={onNext}>
                    <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                    {drill.index + 1 >= totalCount ? t("finish") : t("next")}
                  </Button>
                  {currentMove.refutationLineUci.length > 0 && (
                    <Button
                      variant="secondary"
                      size="compact"
                      onClick={onShowRefutation}
                    >
                      {t("showRefutation")}
                    </Button>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
