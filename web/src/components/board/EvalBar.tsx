"use client";

import { useTranslations } from "next-intl";
import type { Color } from "@lichess-org/chessground/types";
import type { EngineEval } from "@/lib/chess/engine";
import { formatEval, getWhitePercent } from "@/lib/chess/eval";
import { cn } from "@/lib/utils";

export interface EvalBarProps {
  evalInfo: EngineEval;
  orientation: Color;
  turn?: "w" | "b";
  enabled?: boolean;
}

export function EvalBar({
  evalInfo,
  orientation,
  turn,
  enabled = true,
}: EvalBarProps) {
  const t = useTranslations("EvalBar");
  const whitePercent = enabled ? getWhitePercent(evalInfo, turn) : 50;
  const whiteAhead = whitePercent >= 50;
  const label = enabled ? formatEval(evalInfo) : "—";

  const whiteOnBottom = orientation === "white";
  const labelAtTop = whiteAhead ? !whiteOnBottom : whiteOnBottom;

  return (
    <div
      className={cn(
        "relative h-full w-full overflow-hidden rounded-md border border-border-strong select-none transition-opacity duration-200",
        enabled ? "bg-[#1e2220]" : "bg-surface-elevated opacity-65",
      )}
      aria-label={enabled ? t("evaluation", { score: label }) : t("engineOff")}
    >
      <div
        className={cn(
          "absolute inset-x-0 transition-[height] duration-300 ease-out",
          enabled ? "bg-[#f0eee9]" : "bg-foreground-muted/20",
          whiteOnBottom ? "bottom-0" : "top-0",
        )}
        style={{ height: `${whitePercent}%` }}
      />
      <span
        className={cn(
          "pointer-events-none absolute inset-x-0 text-center font-mono text-[10px] leading-tight font-semibold tracking-tight tabular-nums",
          enabled
            ? cn(
                labelAtTop ? "top-1.5" : "bottom-1.5",
                whiteAhead ? "text-[#141715]" : "text-[#e9ebe9]",
              )
            : "top-1/2 -translate-y-1/2 text-foreground-muted",
        )}
      >
        {label}
      </span>
    </div>
  );
}
