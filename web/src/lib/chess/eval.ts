import type { EngineEval } from "./engine";

const EVAL_TANH_SCALE = 400; // centipawns where bar approaches ~88%
const MIN_BAR_PERCENT = 2;
const MAX_BAR_PERCENT = 98;

export interface FormatEvalOptions {
  signedMate?: boolean;
  decimals?: number;
  fallback?: string;
}

export function getWhitePercent(
  evalInfo: EngineEval,
  turn?: "w" | "b",
): number {
  if (evalInfo.mate !== undefined) {
    if (evalInfo.mate > 0) return 100;
    if (evalInfo.mate < 0) return 0;
    return turn === "b" ? 100 : 0; // M0: side to move is checkmated
  }

  if (evalInfo.cp === undefined) return 50;
  const pct = 50 + 50 * Math.tanh(evalInfo.cp / EVAL_TANH_SCALE);
  return Math.max(MIN_BAR_PERCENT, Math.min(MAX_BAR_PERCENT, pct));
}

export function formatEval(
  evalInfo: EngineEval,
  options: FormatEvalOptions = {},
): string {
  const { signedMate = false, decimals = 1, fallback = "0.0" } = options;

  if (evalInfo.mate !== undefined) {
    if (evalInfo.mate === 0) return "M0";
    const prefix = signedMate ? (evalInfo.mate > 0 ? "+M" : "-M") : "M";
    return `${prefix}${Math.abs(evalInfo.mate)}`;
  }

  if (evalInfo.cp === undefined) return fallback;

  const pawns = evalInfo.cp / 100;
  const factor = 10 ** decimals;
  const rounded = Math.round(pawns * factor) / factor;
  if (rounded === 0) return (0).toFixed(decimals);

  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(decimals)}`;
}
