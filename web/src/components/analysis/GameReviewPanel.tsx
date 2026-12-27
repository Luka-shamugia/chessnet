"use client";

import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Database,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Target,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { EvalGraph } from "@/components/analysis/EvalGraph";
import { MoveHistory } from "@/components/analysis/MoveHistory";
import { ClassificationGlyph } from "@/components/board/MoveBadgeOverlay";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { ReviewStatus } from "@/hooks/useGameReview";
import type { MoveEntry } from "@/lib/chess/pgn";
import { formatNormalizedEval } from "@/lib/review/scoring";
import {
  CLASSIFICATION_ORDER,
  type DeepPositionResult,
  type FactCallout,
  type GameReviewResult,
  type MoveClassification,
  type ReviewPreset,
  type ReviewProgress,
  type ReviewedMove,
} from "@/lib/review/types";
import { cn } from "@/lib/utils";

export type ReviewView = "overview" | "moves";

const PRESET_IDS: ReviewPreset[] = ["fast", "deep", "ultra"];

function formatCompactNodes(nodes: number): string {
  if (nodes >= 1_000_000) {
    return `${(nodes / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (nodes >= 1_000) {
    return `${Math.round(nodes / 1_000)}k`;
  }
  return String(nodes);
}

function formatAccuracy(val: number | null): string {
  if (val === null) return "—";
  return `${val.toFixed(1)}%`;
}

export interface GameReviewPanelProps {
  initialFen: string;
  moves: MoveEntry[];
  totalMoves: number;
  currentPly: number;
  reviewView: ReviewView;
  preset: ReviewPreset;
  status: ReviewStatus;
  progress: ReviewProgress | null;
  review: GameReviewResult | null;
  loadedFromCache: boolean;
  errorMessage: string | null;
  positionResult: DeepPositionResult | null;
  positionStatus: ReviewStatus;
  showBestArrow: boolean;
  classifications?: Map<number, MoveClassification>;
  onChangeView: (view: ReviewView) => void;
  onChangePreset: (preset: ReviewPreset) => void;
  onRunReview: (forceRerun?: boolean) => void;
  onCancelReview: () => void;
  onRunPositionCheck: () => void;
  onSelectPly: (ply: number) => void;
  onSelectPlyInMoveView: (ply: number) => void;
  onStartStepping: () => void;
  onNextKeyMoment: () => void;
  onToggleBestArrow: () => void;
  onShowBestLine: (move: ReviewedMove) => void;
  onShowRefutation: (move: ReviewedMove) => void;
  onStartRetry: () => void;
  onPlayDeepMove: (uci: string) => void;
}

function FactLine({
  fact,
  t,
  tTb,
}: {
  fact: FactCallout;
  t: ReturnType<typeof useTranslations<"Review">>;
  tTb: ReturnType<typeof useTranslations<"Tablebase">>;
}) {
  const text = (() => {
    switch (fact.kind) {
      case "best_move":
        return t("facts.bestMove", { san: fact.san, eval: fact.evalText });
      case "allows_mate":
        return t("facts.allowsMate", { moves: fact.moves });
      case "missed_mate":
        return t("facts.missedMate", { moves: fact.moves });
      case "finds_mate":
        return t("facts.findsMate", { moves: fact.moves });
      case "only_good_move":
        return t("facts.onlyGoodMove", {
          bestEval: fact.bestEval,
          secondEval: fact.secondEval,
          secondSan: fact.secondSan,
        });
      case "pv_material_loss":
        return t("facts.pvMaterialLoss", {
          piece: t(`pieces.${fact.piece}`),
        });
      case "pv_material_win":
        return t("facts.pvMaterialWin", {
          piece: t(`pieces.${fact.piece}`),
        });
      case "tablebase_shift":
        return t("facts.tablebaseShift", {
          from: tTb(`categories.${fact.from}`),
          to: tTb(`categories.${fact.to}`),
        });
    }
  })();

  return (
    <li className="flex items-start gap-1.5 text-[11px] leading-snug text-foreground">
      <ArrowRight
        className="mt-0.5 h-3 w-3 shrink-0 text-accent"
        aria-hidden="true"
      />
      <span className="min-w-0">{text}</span>
    </li>
  );
}

export function GameReviewPanel({
  initialFen,
  moves,
  totalMoves,
  currentPly,
  reviewView,
  preset,
  status,
  progress,
  review,
  loadedFromCache,
  errorMessage,
  positionResult,
  positionStatus,
  showBestArrow,
  classifications,
  onChangeView,
  onChangePreset,
  onRunReview,
  onCancelReview,
  onRunPositionCheck,
  onSelectPly,
  onSelectPlyInMoveView,
  onStartStepping,
  onNextKeyMoment,
  onToggleBestArrow,
  onShowBestLine,
  onShowRefutation,
  onStartRetry,
  onPlayDeepMove,
}: GameReviewPanelProps) {
  const t = useTranslations("Review");
  const tTb = useTranslations("Tablebase");
  const tMoves = useTranslations("MoveHistory");

  const isBarePosition = totalMoves < 2;
  const isRunning = status === "running" || positionStatus === "running";
  const currentMove =
    review && currentPly > 0 ? (review.moves[currentPly - 1] ?? null) : null;

  const mistakeCount = review
    ? review.moves.filter(
        (m) =>
          m.classification === "inaccuracy" ||
          m.classification === "mistake" ||
          m.classification === "miss" ||
          m.classification === "blunder",
      ).length
    : 0;

  const top3KeyMoments = review ? review.keyMomentPlies.slice(0, 3) : [];
  const atStart = currentPly === 0;
  const atEnd = currentPly >= moves.length;

  // ======================================================================
  // VIEW B — Move Review (Step-through view with pinned breakdown + moves)
  // ======================================================================
  if (!isBarePosition && review && !isRunning && reviewView === "moves") {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden">
        {/* Compact View B header */}
        <div className="flex shrink-0 items-center justify-between gap-2">
          <Button
            variant="secondary"
            size="compact"
            onClick={() => onChangeView("overview")}
            className="h-7 px-2 text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            {t("overview")}
          </Button>

          <span className="min-w-0 truncate font-mono text-xs font-semibold text-foreground">
            {currentMove
              ? `${currentMove.moveNumber}${currentMove.mover === "w" ? "." : "..."} ${currentMove.san}`
              : t("startPosition")}
          </span>

          <Button
            variant="secondary"
            size="compact"
            onClick={onStartRetry}
            disabled={mistakeCount === 0}
            title={t("retryMistakesBtn", { count: mistakeCount })}
            className="h-7 shrink-0 px-2 text-[11px]"
          >
            <Target className="h-3 w-3 text-accent" aria-hidden="true" />
            <span className="hidden sm:inline">{t("retryShort")}</span>
            <span className="font-mono tabular-nums">{mistakeCount}</span>
          </Button>
        </div>

        {/* Pinned Move Breakdown Card (always visible at TOP without scrolling) */}
        <Card className="shrink-0">
          <CardContent className="flex flex-col gap-2 p-2.5 text-xs">
            {!currentMove ? (
              <p className="text-foreground-muted">{t("selectMoveHint")}</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <ClassificationGlyph
                      classification={currentMove.classification}
                      size={24}
                      className="shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-1.5">
                        <span className="font-mono text-sm font-bold text-foreground">
                          {currentMove.moveNumber}
                          {currentMove.mover === "w" ? "." : "..."}{" "}
                          {currentMove.san}
                        </span>
                        <span className="truncate text-xs font-medium text-foreground-muted">
                          {t(`classes.${currentMove.classification}`)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <Badge>
                    {t("moveAccuracy", {
                      value: currentMove.moveAccuracy.toFixed(1),
                    })}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-elevated/60 px-2 py-1 font-mono text-[11px] tabular-nums">
                  <span className="text-foreground">
                    {formatNormalizedEval(currentMove.evalBefore)} →{" "}
                    <strong>
                      {formatNormalizedEval(currentMove.evalAfter)}
                    </strong>
                  </span>
                  <span
                    className={cn(
                      currentMove.deltaWinPct >= 5
                        ? "text-danger"
                        : "text-foreground-muted",
                    )}
                  >
                    {currentMove.deltaWinPct > 0
                      ? `-${currentMove.deltaWinPct.toFixed(1)}% ${t("winShort")}`
                      : `0% ${t("winShort")}`}
                  </span>
                </div>

                <div className="font-mono text-[10px] tabular-nums text-foreground-muted">
                  {currentMove.source === "book"
                    ? t("sourceBook")
                    : currentMove.source === "tablebase"
                      ? t("sourceTablebase")
                      : currentMove.source === "terminal"
                        ? t("sourceTerminal")
                        : t("proofMeta", {
                            depth: currentMove.depth,
                            nodes: formatCompactNodes(currentMove.nodes),
                          })}
                </div>

                {currentMove.facts.length > 0 && (
                  <ul className="flex flex-col gap-1 border-t border-border pt-1.5">
                    {currentMove.facts.map((fact, idx) => (
                      <FactLine
                        key={`${currentMove.ply}-${fact.kind}-${idx}`}
                        fact={fact}
                        t={t}
                        tTb={tTb}
                      />
                    ))}
                  </ul>
                )}

                {(currentMove.bestLineUci.length > 0 ||
                  currentMove.refutationLineUci.length > 0) && (
                  <div className="flex flex-wrap gap-1.5 border-t border-border pt-1.5">
                    {currentMove.bestLineUci.length > 0 &&
                      currentMove.bestMoveUci !== currentMove.uci && (
                        <Button
                          variant="secondary"
                          size="compact"
                          onClick={() => onShowBestLine(currentMove)}
                          className="h-7 px-2.5 text-[11px]"
                        >
                          {t("showBestLine")}
                        </Button>
                      )}
                    {currentMove.refutationLineUci.length > 0 &&
                      (currentMove.classification === "inaccuracy" ||
                        currentMove.classification === "mistake" ||
                        currentMove.classification === "miss" ||
                        currentMove.classification === "blunder") && (
                        <Button
                          variant="secondary"
                          size="compact"
                          onClick={() => onShowRefutation(currentMove)}
                          className="h-7 px-2.5 text-[11px]"
                        >
                          {t("showRefutation")}
                        </Button>
                      )}
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        {/* Slim Mini Eval Graph (~48px height) */}
        <EvalGraph
          review={review}
          currentPly={currentPly}
          onSelectPly={onSelectPly}
          compact
        />

        {/* Scrollable Reviewed Move Notation List */}
        <MoveHistory
          initialFen={initialFen}
          moves={moves}
          currentPly={currentPly}
          onSelectPly={onSelectPly}
          showControls={false}
          classifications={classifications}
          className="min-h-[120px] flex-1"
        />

        {/* Fixed Bottom Navigation Strip: |< < Next Key Moment > >| + Best Arrow toggle */}
        <Card className="shrink-0 p-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <div className="flex items-center gap-1">
              <Button
                variant="secondary"
                size="icon"
                disabled={atStart}
                onClick={() => onSelectPly(0)}
                aria-label={tMoves("start")}
                title={tMoves("start")}
                className="h-8 w-8"
              >
                <ChevronFirst className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                variant="secondary"
                size="icon"
                disabled={atStart}
                onClick={() => onSelectPly(currentPly - 1)}
                aria-label={tMoves("previousMove")}
                title={tMoves("previousMove")}
                className="h-8 w-8"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                variant="primary"
                size="compact"
                disabled={review.keyMomentPlies.length === 0}
                onClick={onNextKeyMoment}
                className="h-8 px-2 text-[11px]"
              >
                {t("nextKeyMoment")}
              </Button>
              <Button
                variant="secondary"
                size="icon"
                disabled={atEnd}
                onClick={() => onSelectPly(currentPly + 1)}
                aria-label={tMoves("nextMove")}
                title={tMoves("nextMove")}
                className="h-8 w-8"
              >
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                variant="secondary"
                size="icon"
                disabled={atEnd}
                onClick={() => onSelectPly(moves.length)}
                aria-label={tMoves("latestMove")}
                title={tMoves("latestMove")}
                className="h-8 w-8"
              >
                <ChevronLast className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={showBestArrow}
              aria-label={t("bestArrowToggle")}
              title={t("bestArrowToggle")}
              onClick={onToggleBestArrow}
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-sm px-1 text-[10px] text-foreground-muted outline-hidden hover:text-foreground focus-visible:ring-3 focus-visible:ring-accent/35"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "relative inline-flex h-4 w-7 items-center rounded-full border transition-colors",
                  showBestArrow
                    ? "border-accent bg-accent"
                    : "border-border-strong bg-surface-elevated",
                )}
              >
                <span
                  className={cn(
                    "block h-2.5 w-2.5 rounded-full bg-white transition-transform",
                    showBestArrow ? "translate-x-[13px]" : "translate-x-[2px]",
                  )}
                />
              </span>
            </button>
          </div>
        </Card>
      </div>
    );
  }

  // ======================================================================
  // VIEW A — Overview (or Running / Idle / Bare FEN Deep Position Check)
  // ======================================================================
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-0.5">
        {/* Compact Top Bar: Fast | Deep | Ultra + Run / Re-run */}
        <Card className="shrink-0">
          <CardContent className="flex flex-col gap-2.5 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="group"
                aria-label={t("presetLabel")}
                className="inline-flex h-7 shrink-0 items-center rounded-md border border-border bg-surface-elevated p-0.5"
              >
                {PRESET_IDS.map((id) => {
                  const active = preset === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={isRunning}
                      aria-pressed={active}
                      title={t(`presets.${id}Tip`)}
                      onClick={() => onChangePreset(id)}
                      className={cn(
                        "inline-flex h-full cursor-pointer items-center justify-center rounded-[4px] px-2.5 text-[11px] leading-none font-medium whitespace-nowrap transition-colors outline-hidden focus-visible:ring-3 focus-visible:ring-accent/35 disabled:pointer-events-none disabled:opacity-50",
                        active
                          ? "bg-surface text-foreground shadow-xs"
                          : "text-foreground-muted hover:text-foreground",
                      )}
                    >
                      {t(`presets.${id}`)}
                    </button>
                  );
                })}
              </div>

              {!isRunning && !isBarePosition && review && (
                <div className="flex items-center gap-1.5">
                  {loadedFromCache && (
                    <Badge className="gap-1">
                      <Database className="h-3 w-3" aria-hidden="true" />
                      {t("cached")}
                    </Badge>
                  )}
                  <Button
                    variant="secondary"
                    size="icon"
                    onClick={() => onRunReview(true)}
                    aria-label={t("rerun")}
                    title={t("rerun")}
                    className="h-7 w-7"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>

            {!isRunning && isBarePosition && (
              <Button
                variant="primary"
                size="compact"
                onClick={onRunPositionCheck}
                className="w-full"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {t("runDeepCheck")}
              </Button>
            )}

            {!isRunning && !isBarePosition && !review && (
              <Button
                variant="primary"
                size="compact"
                onClick={() => onRunReview(false)}
                className="w-full"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                {t("runReview")}
              </Button>
            )}

            {isRunning && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 text-[11px] text-foreground-muted">
                  <span className="truncate font-medium text-foreground">
                    {isBarePosition
                      ? t("deepChecking")
                      : progress
                        ? t(`progress.${progress.phase}`, {
                            current: progress.current,
                            total: progress.total,
                          })
                        : t("progress.pass1", {
                            current: 0,
                            total: totalMoves + 1,
                          })}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums">
                    {progress && !isBarePosition ? `${progress.percent}%` : "…"}
                  </span>
                </div>

                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
                  <div
                    className={cn(
                      "h-full bg-accent transition-[width] duration-200",
                      isBarePosition && "w-1/2 animate-pulse",
                    )}
                    style={
                      isBarePosition
                        ? undefined
                        : { width: `${progress?.percent ?? 4}%` }
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] tabular-nums text-foreground-muted">
                    {!isBarePosition &&
                    progress?.estimatedRemainingSec !== undefined &&
                    progress.estimatedRemainingSec > 0
                      ? t("eta", { sec: progress.estimatedRemainingSec })
                      : ""}
                  </span>
                  <Button
                    variant="danger"
                    size="compact"
                    onClick={onCancelReview}
                  >
                    <Square className="h-3 w-3" aria-hidden="true" />
                    {t("cancel")}
                  </Button>
                </div>
              </div>
            )}

            {errorMessage && (
              <p
                role="alert"
                className="rounded-md border border-danger/30 bg-danger-subtle px-2.5 py-1.5 text-xs text-danger"
              >
                {errorMessage}
              </p>
            )}
          </CardContent>
        </Card>

        {/* Bare FEN Deep Position Check result */}
        {isBarePosition && positionResult && (
          <Card className="shrink-0">
            <CardHeader className="px-3 py-2">
              <span className="text-xs font-semibold text-foreground">
                {t("deepCheckResult")}
              </span>
              <span className="font-mono text-[10px] tabular-nums text-foreground-muted">
                {t("proofMeta", {
                  depth: positionResult.achievedDepth,
                  nodes: formatCompactNodes(positionResult.achievedNodes),
                })}
              </span>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 p-2.5 text-xs">
              {positionResult.gapOver2ndWinPct !== null && (
                <div className="flex items-center justify-between rounded-md border border-border bg-surface-elevated/60 px-2.5 py-1.5 text-[11px]">
                  <span className="text-foreground-muted">
                    {t("topGapLabel")}
                  </span>
                  <Badge
                    variant={
                      positionResult.gapOver2ndWinPct >= 10
                        ? "accent"
                        : "neutral"
                    }
                  >
                    {t("winPctGap", {
                      value: positionResult.gapOver2ndWinPct.toFixed(1),
                    })}
                  </Badge>
                </div>
              )}

              {positionResult.lines.length === 0 ? (
                <p className="text-foreground-muted">{t("noLegalMoves")}</p>
              ) : (
                <div className="flex flex-col gap-1">
                  {positionResult.lines.map((line) => (
                    <button
                      key={line.multipv}
                      type="button"
                      disabled={!line.bestMoveUci}
                      onClick={() => {
                        if (line.bestMoveUci) onPlayDeepMove(line.bestMoveUci);
                      }}
                      className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md border border-transparent bg-surface-elevated/55 px-2 py-1.5 text-left transition-colors outline-hidden hover:border-border-strong hover:bg-surface-hover focus-visible:ring-3 focus-visible:ring-accent/35 disabled:cursor-default"
                    >
                      <span className="w-[3.25rem] shrink-0 rounded-sm bg-surface px-1 py-0.5 text-center font-mono text-[11px] font-semibold tabular-nums text-foreground">
                        {formatNormalizedEval(line)}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground-muted">
                        {line.pvSan.map((san, idx) => (
                          <span
                            key={`${line.multipv}-${idx}-${san}`}
                            className={
                              idx === 0
                                ? "font-semibold text-foreground"
                                : undefined
                            }
                          >
                            {idx > 0 ? " " : ""}
                            {san}
                          </span>
                        ))}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Overview Summary Cards */}
        {!isBarePosition && review && (
          <>
            {/* Accuracy & ACPL + Opening */}
            <Card className="shrink-0">
              <CardContent className="flex flex-col gap-2 p-2.5">
                {review.opening && (
                  <div className="flex items-center gap-1.5 rounded-md border border-border bg-surface-elevated/60 px-2 py-1 text-[11px]">
                    <BookOpen
                      className="h-3.5 w-3.5 shrink-0 text-accent"
                      aria-hidden="true"
                    />
                    <span className="shrink-0 font-mono font-semibold text-accent">
                      {review.opening.eco}
                    </span>
                    <span className="min-w-0 truncate text-foreground">
                      {review.opening.name}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col items-center gap-0.5 rounded-md border border-border bg-[#f0eee9]/10 py-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-foreground-muted">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 rounded-full border border-border-strong bg-[#f0eee9]"
                      />
                      {t("white")}
                    </span>
                    <span className="font-mono text-xl leading-tight font-bold tabular-nums text-foreground">
                      {formatAccuracy(review.whiteAccuracy)}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-foreground-muted">
                      {review.whiteAcpl !== null
                        ? t("acpl", { value: review.whiteAcpl })
                        : "—"}
                    </span>
                  </div>

                  <div className="flex flex-col items-center gap-0.5 rounded-md border border-border bg-[#1e2220]/30 py-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-foreground-muted">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 rounded-full border border-border-strong bg-[#1e2220]"
                      />
                      {t("black")}
                    </span>
                    <span className="font-mono text-xl leading-tight font-bold tabular-nums text-foreground">
                      {formatAccuracy(review.blackAccuracy)}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-foreground-muted">
                      {review.blackAcpl !== null
                        ? t("acpl", { value: review.blackAcpl })
                        : "—"}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Interactive Eval Graph (clicking jumps into View B at that ply) */}
            <Card className="shrink-0 p-2">
              <EvalGraph
                review={review}
                currentPly={currentPly}
                onSelectPly={onSelectPlyInMoveView}
              />
            </Card>

            {/* Phase Accuracy Breakdown */}
            {review.phases.length > 0 && (
              <Card className="shrink-0">
                <CardContent className="p-2.5">
                  <div className="grid grid-cols-[minmax(0,1fr)_3.5rem_3.5rem] items-center gap-1 border-b border-border pb-1 text-[10px] font-medium text-foreground-muted">
                    <span>{t("phaseCol")}</span>
                    <span className="text-right">{t("white")}</span>
                    <span className="text-right">{t("black")}</span>
                  </div>
                  <div className="flex flex-col divide-y divide-border/60">
                    {review.phases.map((p) => (
                      <div
                        key={p.phase}
                        className="grid grid-cols-[minmax(0,1fr)_3.5rem_3.5rem] items-center gap-1 py-1 text-[11px]"
                      >
                        <span className="truncate font-medium text-foreground">
                          {t(`phases.${p.phase}`)}
                        </span>
                        <span className="text-right font-mono tabular-nums text-foreground">
                          {formatAccuracy(p.white)}
                        </span>
                        <span className="text-right font-mono tabular-nums text-foreground">
                          {formatAccuracy(p.black)}
                        </span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* ALL 10 Classes Counts Matrix (0 counts dimmed, never hidden) */}
            <Card className="shrink-0">
              <CardContent className="p-2">
                <div className="grid grid-cols-[2.25rem_minmax(0,1fr)_2.25rem] items-center gap-1 border-b border-border pb-1 text-[10px] font-medium text-foreground-muted">
                  <span className="text-center">{t("white")}</span>
                  <span className="text-center">{t("classificationCol")}</span>
                  <span className="text-center">{t("black")}</span>
                </div>
                <div className="flex flex-col divide-y divide-border/40">
                  {CLASSIFICATION_ORDER.map((cls) => {
                    const wCount = review.counts.white[cls];
                    const bCount = review.counts.black[cls];
                    const bothZero = wCount === 0 && bCount === 0;
                    return (
                      <div
                        key={cls}
                        className={cn(
                          "grid grid-cols-[2.25rem_minmax(0,1fr)_2.25rem] items-center gap-1 py-0.5 text-[11px]",
                          bothZero && "opacity-45",
                        )}
                      >
                        <span
                          className={cn(
                            "text-center font-mono font-semibold tabular-nums",
                            wCount === 0
                              ? "text-foreground-muted"
                              : "text-foreground",
                          )}
                        >
                          {wCount}
                        </span>
                        <span className="flex min-w-0 items-center justify-center gap-1.5">
                          <ClassificationGlyph
                            classification={cls}
                            size={14}
                            className="shrink-0"
                          />
                          <span className="truncate font-medium text-foreground">
                            {t(`classes.${cls}`)}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "text-center font-mono font-semibold tabular-nums",
                            bCount === 0
                              ? "text-foreground-muted"
                              : "text-foreground",
                          )}
                        >
                          {bCount}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            {/* Top 3 Key Moments chips */}
            {top3KeyMoments.length > 0 && (
              <div className="flex shrink-0 flex-wrap gap-1.5">
                {top3KeyMoments.map((ply) => {
                  const m = review.moves[ply - 1];
                  if (!m) return null;
                  return (
                    <button
                      key={m.ply}
                      type="button"
                      onClick={() => onSelectPlyInMoveView(m.ply)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[11px] font-medium text-foreground transition-colors outline-hidden hover:border-border-strong hover:bg-surface-hover focus-visible:ring-3 focus-visible:ring-accent/35"
                    >
                      <ClassificationGlyph
                        classification={m.classification}
                        size={13}
                        className="shrink-0"
                      />
                      <span className="font-mono font-semibold">
                        {m.moveNumber}
                        {m.mover === "w" ? "." : "..."} {m.san}
                      </span>
                      <span className="font-mono text-[10px] tabular-nums text-danger">
                        -{Math.round(m.deltaWinPct)}%
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Sticky Bottom CTA Bar (always visible in Overview without scrolling) */}
      {!isBarePosition && review && !isRunning && (
        <div className="flex shrink-0 flex-wrap gap-2 border-t border-border bg-background pt-2">
          <Button
            variant="primary"
            size="compact"
            onClick={onStartStepping}
            className="flex-1"
          >
            {t("startReview")}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            variant="secondary"
            size="compact"
            onClick={onStartRetry}
            disabled={mistakeCount === 0}
          >
            <Target className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            {t("retryMistakesBtn", { count: mistakeCount })}
          </Button>
        </div>
      )}
    </div>
  );
}
