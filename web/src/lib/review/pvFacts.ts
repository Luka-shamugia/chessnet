import { Chess } from "chess.js";
import type { TablebaseCategory } from "@/lib/chess/tablebase";
import {
  formatNormalizedEval,
  getMaterialBalance,
  isMateAgainstMover,
  isMateForMover,
} from "@/lib/review/scoring";
import type {
  EnginePvLine,
  FactCallout,
  MaterialPieceKind,
  MoveClassification,
  NormalizedEval,
} from "@/lib/review/types";

function deltaToPieceKind(absDelta: number): MaterialPieceKind | null {
  if (absDelta >= 8) return "queen";
  if (absDelta >= 5) return "rook";
  if (absDelta >= 3) return "minor";
  if (absDelta >= 1) return "pawn";
  return null;
}

/**
 * Replays up to `maxPlies` of a concrete Stockfish PV using chess.js and
 * returns the verified net material delta from `perspective`'s point of view.
 * Returns null if the PV is empty or cannot be replayed cleanly.
 */
function measurePvMaterialDelta(
  startFen: string,
  pvUci: string[],
  perspective: "w" | "b",
  maxPlies = 8,
): number | null {
  if (pvUci.length === 0) return null;
  let chess: Chess;
  try {
    chess = new Chess(startFen);
  } catch {
    return null;
  }

  const startBalance = getMaterialBalance(startFen, perspective);
  let played = 0;

  for (const uci of pvUci.slice(0, maxPlies)) {
    if (uci.length < 4) break;
    try {
      const moved = chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? uci[4] : undefined,
      });
      if (!moved) break;
      played += 1;
    } catch {
      break;
    }
  }

  if (played === 0) return null;
  const endBalance = getMaterialBalance(chess.fen(), perspective);
  return endBalance - startBalance;
}

export interface BuildFactsInput {
  mover: "w" | "b";
  classification: MoveClassification;
  playedUci: string;
  fenBefore: string;
  fenAfter: string;
  evalBefore: NormalizedEval;
  evalAfter: NormalizedEval;
  bestMoveUci?: string;
  bestMoveSan?: string;
  bestLineUci: string[];
  refutationLineUci: string[];
  multiPvLines?: EnginePvLine[];
  gapOver2ndWinPct?: number;
  tbBefore?: TablebaseCategory;
  tbAfter?: TablebaseCategory;
}

/**
 * Produces strictly factual, zero-hallucination callouts derived purely from
 * Stockfish UCI evaluations, MultiPV gaps, chess.js PV replay, and Syzygy WDL.
 */
export function buildFactualCallouts(input: BuildFactsInput): FactCallout[] {
  const {
    mover,
    classification,
    playedUci,
    fenBefore,
    fenAfter,
    evalBefore,
    evalAfter,
    bestMoveUci,
    bestMoveSan,
    bestLineUci,
    refutationLineUci,
    multiPvLines,
    gapOver2ndWinPct,
    tbBefore,
    tbAfter,
  } = input;

  const facts: FactCallout[] = [];
  const isError =
    classification === "inaccuracy" ||
    classification === "mistake" ||
    classification === "miss" ||
    classification === "blunder";

  // 1. Forced mate proof
  const wasMatedBefore = isMateAgainstMover(evalBefore, mover);
  const allowsMateAfter = isMateAgainstMover(evalAfter, mover);
  const hadMateBefore = isMateForMover(evalBefore, mover);
  const keepsMateAfter = isMateForMover(evalAfter, mover);

  if (
    !wasMatedBefore &&
    allowsMateAfter &&
    evalAfter.whiteMate !== undefined &&
    Math.abs(evalAfter.whiteMate) > 0
  ) {
    facts.push({ kind: "allows_mate", moves: Math.abs(evalAfter.whiteMate) });
  } else if (
    hadMateBefore &&
    !keepsMateAfter &&
    evalBefore.whiteMate !== undefined &&
    Math.abs(evalBefore.whiteMate) > 0
  ) {
    facts.push({ kind: "missed_mate", moves: Math.abs(evalBefore.whiteMate) });
  } else if (
    !hadMateBefore &&
    keepsMateAfter &&
    evalAfter.whiteMate !== undefined &&
    Math.abs(evalAfter.whiteMate) > 0
  ) {
    facts.push({ kind: "finds_mate", moves: Math.abs(evalAfter.whiteMate) });
  }

  // 2. Best move comparison when played move differs from engine #1
  if (
    isError &&
    bestMoveSan &&
    bestMoveUci &&
    bestMoveUci !== playedUci
  ) {
    facts.push({
      kind: "best_move",
      san: bestMoveSan,
      evalText: formatNormalizedEval(evalBefore),
    });
  }

  // 3. Only-good-move proof from Pass-2 MultiPV
  if (
    (classification === "brilliant" || classification === "great") &&
    multiPvLines &&
    multiPvLines.length >= 2 &&
    gapOver2ndWinPct !== undefined &&
    gapOver2ndWinPct >= 6
  ) {
    const first = multiPvLines.find((l) => l.multipv === 1) ?? multiPvLines[0];
    const second = multiPvLines.find((l) => l.multipv === 2) ?? multiPvLines[1];
    if (first && second && second.pvSan[0]) {
      facts.push({
        kind: "only_good_move",
        bestEval: formatNormalizedEval(first),
        secondEval: formatNormalizedEval(second),
        secondSan: second.pvSan[0],
      });
    }
  }

  // 4. Concrete PV material outcome verified via chess.js replay
  if (isError && refutationLineUci.length > 0 && !allowsMateAfter) {
    // Measure from pre-move baseline after played move + refutation PV.
    const refDelta = measurePvMaterialDelta(
      fenAfter,
      refutationLineUci,
      mover,
      8,
    );
    if (refDelta !== null && refDelta <= -1) {
      const piece = deltaToPieceKind(Math.abs(refDelta));
      if (piece && Math.abs(refDelta) >= 2) {
        facts.push({ kind: "pv_material_loss", piece });
      }
    }
  }

  if (
    (classification === "brilliant" || classification === "great") &&
    bestLineUci.length > 0 &&
    !keepsMateAfter
  ) {
    const bestDelta = measurePvMaterialDelta(fenBefore, bestLineUci, mover, 8);
    if (bestDelta !== null && bestDelta >= 2) {
      const piece = deltaToPieceKind(bestDelta);
      if (piece) {
        facts.push({ kind: "pv_material_win", piece });
      }
    }
  }

  // 5. Syzygy tablebase WDL shift (<= 7 pieces)
  if (tbBefore && tbAfter && tbBefore !== tbAfter) {
    facts.push({
      kind: "tablebase_shift",
      from: tbBefore,
      to: tbAfter,
    });
  }

  return facts;
}
