"use client";

import { Cpu } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { StockfishAnalysis } from "@/hooks/useStockfish";
import { formatEval } from "@/lib/chess/eval";
import { cn } from "@/lib/utils";

export interface EngineCardProps {
  enabled: boolean;
  multiPv: 1 | 3;
  analysis: StockfishAnalysis;
  onToggleEnabled: () => void;
  onChangeMultiPv: (count: 1 | 3) => void;
  onSelectMove: (uci: string) => void;
}

export function EngineCard({
  enabled,
  multiPv,
  analysis,
  onToggleEnabled,
  onChangeMultiPv,
  onSelectMove,
}: EngineCardProps) {
  const t = useTranslations("Analysis.engine");

  const isSearching =
    enabled &&
    (analysis.status === "searching" || analysis.status === "initializing");
  const isDone = enabled && analysis.status === "done";
  const hasEval = analysis.cp !== undefined || analysis.mate !== undefined;
  const headlineEval = hasEval
    ? formatEval(analysis, { signedMate: true, decimals: 2, fallback: "—" })
    : "—";

  const statusText = (() => {
    if (!enabled) return t("off");
    if (analysis.status === "initializing") return t("initializing");
    if (analysis.status === "done") {
      if (analysis.depth === 0) return t("gameOver");
      return t("doneDepth", { depth: analysis.depth });
    }
    if (analysis.depth > 0) return t("searchingDepth", { depth: analysis.depth });
    return t("initializing");
  })();

  const scoreTone = (() => {
    if (analysis.mate !== undefined) {
      return analysis.mate > 0
        ? "success"
        : analysis.mate < 0
          ? "danger"
          : "neutral";
    }
    if (analysis.cp === undefined) return "neutral";
    if (analysis.cp >= 50) return "success";
    if (analysis.cp <= -50) return "danger";
    return "neutral";
  })();

  return (
    <Card className="shrink-0">
      <CardHeader
        className={cn(
          "gap-2 px-3 py-2",
          !enabled && "border-b-0",
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label={t("toggleLabel")}
            title={t("toggleLabel")}
            onClick={onToggleEnabled}
            className={cn(
              "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors outline-hidden focus-visible:ring-3 focus-visible:ring-accent/35",
              enabled
                ? "border-accent bg-accent"
                : "border-border-strong bg-surface-elevated",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "pointer-events-none block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform",
                enabled ? "translate-x-[17px]" : "translate-x-[2px]",
              )}
            />
          </button>

          <Cpu
            className={cn(
              "h-3.5 w-3.5 shrink-0",
              enabled ? "text-accent" : "text-foreground-muted",
            )}
            aria-hidden="true"
          />

          <span
            className={cn(
              "truncate text-xs font-semibold",
              enabled ? "text-foreground" : "text-foreground-muted",
            )}
          >
            {enabled ? t("title") : t("off")}
          </span>

          {enabled && (
            <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums text-foreground-muted">
              <span
                aria-hidden="true"
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  isSearching
                    ? "animate-pulse bg-accent"
                    : isDone
                      ? "bg-success"
                      : "bg-foreground-muted/50",
                )}
              />
              {statusText}
            </span>
          )}
        </div>

        {enabled ? (
          <div className="flex shrink-0 items-center gap-2">
            <Badge
              variant={scoreTone}
              className="min-w-[3.25rem] justify-center font-mono text-xs font-semibold"
            >
              {headlineEval}
            </Badge>

            <div
              role="group"
              aria-label={t("linesGroup")}
              className="inline-flex h-6 shrink-0 items-center rounded-md border border-border bg-surface-elevated p-0.5"
            >
              {([1, 3] as const).map((count) => {
                const active = multiPv === count;
                return (
                  <button
                    key={count}
                    type="button"
                    aria-pressed={active}
                    aria-label={t("lineCount", { count })}
                    title={t("lineCount", { count })}
                    onClick={() => onChangeMultiPv(count)}
                    className={cn(
                      "inline-flex h-full min-w-[1.35rem] cursor-pointer items-center justify-center rounded-[4px] px-1.5 font-mono text-[11px] leading-none font-semibold transition-colors outline-hidden focus-visible:ring-3 focus-visible:ring-accent/35",
                      active
                        ? "bg-surface text-foreground shadow-xs"
                        : "text-foreground-muted hover:text-foreground",
                    )}
                  >
                    {count}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <span className="font-mono text-[11px] text-foreground-muted">
            {t("offHint")}
          </span>
        )}
      </CardHeader>

      {enabled && (
        <CardContent className="px-2.5 py-2">
          {analysis.lines.length === 0 ? (
            <p className="px-1 py-0.5 text-xs text-foreground-muted">
              {analysis.status === "done"
                ? t("noLines")
                : t("waitingForLines")}
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {analysis.lines.slice(0, multiPv).map((line) => {
                const lineEval = formatEval(line, {
                  signedMate: true,
                  decimals: 2,
                  fallback: "—",
                });
                const firstUci = line.pvUci[0];
                const firstSan = line.pvSan[0];
                const pvPreview = line.pvSan.join(" ");

                return (
                  <button
                    key={line.multipv}
                    type="button"
                    disabled={!firstUci}
                    onClick={() => {
                      if (firstUci) onSelectMove(firstUci);
                    }}
                    title={firstSan ? `${t("playLine", { move: firstSan })} — ${pvPreview}` : pvPreview}
                    className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md border border-transparent bg-surface-elevated/55 px-2 py-1 text-left transition-colors outline-hidden hover:border-border-strong hover:bg-surface-hover focus-visible:ring-3 focus-visible:ring-accent/35 disabled:cursor-default"
                  >
                    <span className="w-[3.25rem] shrink-0 rounded-sm bg-surface px-1 py-0.5 text-center font-mono text-[11px] leading-tight font-semibold tabular-nums text-foreground">
                      {lineEval}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] leading-snug text-foreground-muted">
                      {line.pvSan.map((san, idx) => (
                        <span
                          key={`${line.multipv}-${idx}-${san}`}
                          className={
                            idx === 0 ? "font-semibold text-foreground" : undefined
                          }
                        >
                          {idx > 0 ? " " : ""}
                          {san}
                        </span>
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}
