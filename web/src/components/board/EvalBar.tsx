"use client";

import { useTranslations } from "next-intl";
import type { Color } from "@lichess-org/chessground/types";
import type { EngineEval } from "@/lib/chess/engine";
import { formatEval, getWhitePercent } from "@/lib/chess/eval";

export interface EvalBarProps {
  evalInfo: EngineEval;
  orientation: Color;
  turn?: "w" | "b";
}

export function EvalBar({ evalInfo, orientation, turn }: EvalBarProps) {
  const t = useTranslations("EvalBar");
  const whitePercent = getWhitePercent(evalInfo, turn);
  const whiteAhead = whitePercent >= 50;
  const label = formatEval(evalInfo);

  const whiteOnBottom = orientation === "white";
  const labelAtTop = whiteAhead ? !whiteOnBottom : whiteOnBottom;

  return (
    <div
      className="relative h-full w-full overflow-hidden rounded border border-neutral-400/50 bg-neutral-800 select-none"
      aria-label={t("evaluation", { score: label })}
    >
      <div
        className={`absolute right-0 left-0 bg-neutral-100 transition-[height] duration-300 ease-out ${
          whiteOnBottom ? "bottom-0" : "top-0"
        }`}
        style={{ height: `${whitePercent}%` }}
      />
      <span
        className={`absolute right-0 left-0 text-center text-[10px] font-semibold tabular-nums ${
          labelAtTop ? "top-1" : "bottom-1"
        } ${whiteAhead ? "text-neutral-900" : "text-neutral-100"}`}
      >
        {label}
      </span>
    </div>
  );
}
