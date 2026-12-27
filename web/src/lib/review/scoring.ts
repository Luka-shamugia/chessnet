import { Chess, type PieceSymbol } from "chess.js";
import type {
  EnginePvLine,
  GamePhase,
  MoveClassification,
  NormalizedEval,
} from "@/lib/review/types";

const MAX_CLAMPED_CP = 1000;
const WIN_PCT_SLOPE = -0.00368208;

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

export function clamp(min: number, max: number, value: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Converts a Stockfish UCI score (always relative to side-to-move in `fen`)
 * into White's perspective.
 */
export function normalizeToWhiteEval(
  raw: { cp?: number; mate?: number },
  fen: string,
): NormalizedEval {
  const sideToMove: "w" | "b" = fen.trim().split(/\s+/)[1] === "b" ? "b" : "w";
  const sign = sideToMove === "b" ? -1 : 1;

  if (raw.mate !== undefined) {
    if (raw.mate === 0) {
      return { whiteMate: 0, matedSide: sideToMove };
    }
    const whiteMate = raw.mate * sign;
    return { whiteMate: whiteMate === 0 ? 0 : whiteMate };
  }

  if (raw.cp !== undefined) {
    const whiteCp = raw.cp * sign;
    return { whiteCp: whiteCp === 0 ? 0 : whiteCp };
  }

  return { whiteCp: 0 };
}

export function isMateForMover(evalInfo: NormalizedEval, mover: "w" | "b"): boolean {
  if (evalInfo.whiteMate === undefined) return false;
  if (evalInfo.whiteMate === 0) {
    return mover === "w"
      ? evalInfo.matedSide === "b"
      : evalInfo.matedSide === "w";
  }
  return mover === "w" ? evalInfo.whiteMate > 0 : evalInfo.whiteMate < 0;
}

export function isMateAgainstMover(
  evalInfo: NormalizedEval,
  mover: "w" | "b",
): boolean {
  if (evalInfo.whiteMate === undefined) return false;
  if (evalInfo.whiteMate === 0) {
    return mover === "w"
      ? evalInfo.matedSide === "w"
      : evalInfo.matedSide === "b";
  }
  return mover === "w" ? evalInfo.whiteMate < 0 : evalInfo.whiteMate > 0;
}

export function evalToClampedCp(evalInfo: NormalizedEval): number {
  if (evalInfo.whiteMate !== undefined) {
    if (evalInfo.whiteMate === 0) {
      return evalInfo.matedSide === "b" ? MAX_CLAMPED_CP : -MAX_CLAMPED_CP;
    }
    return evalInfo.whiteMate > 0 ? MAX_CLAMPED_CP : -MAX_CLAMPED_CP;
  }
  return clamp(-MAX_CLAMPED_CP, MAX_CLAMPED_CP, evalInfo.whiteCp ?? 0);
}

/**
 * Lichess published Win% curve (White's perspective, 0..100).
 */
export function evalToWinPctWhite(evalInfo: NormalizedEval): number {
  if (evalInfo.whiteMate !== undefined) {
    if (evalInfo.whiteMate === 0) {
      return evalInfo.matedSide === "b" ? 100 : 0;
    }
    return evalInfo.whiteMate > 0 ? 100 : 0;
  }
  const clampedCp = clamp(-MAX_CLAMPED_CP, MAX_CLAMPED_CP, evalInfo.whiteCp ?? 0);
  return 50 + 50 * (2 / (1 + Math.exp(WIN_PCT_SLOPE * clampedCp)) - 1);
}

export function evalToMoverWinPct(
  evalInfo: NormalizedEval,
  mover: "w" | "b",
): number {
  const whitePct = evalToWinPctWhite(evalInfo);
  return mover === "w" ? whitePct : 100 - whitePct;
}

export function formatNormalizedEval(
  evalInfo: NormalizedEval,
  decimals = 2,
): string {
  if (evalInfo.whiteMate !== undefined) {
    if (evalInfo.whiteMate === 0) {
      return evalInfo.matedSide === "b" ? "1-0" : "0-1";
    }
    return `${evalInfo.whiteMate > 0 ? "+M" : "-M"}${Math.abs(evalInfo.whiteMate)}`;
  }
  const pawns = (evalInfo.whiteCp ?? 0) / 100;
  const rounded = Math.round(pawns * 10 ** decimals) / 10 ** decimals;
  if (rounded === 0) return (0).toFixed(decimals);
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(decimals)}`;
}

/**
 * Lichess published per-move Accuracy% formula.
 */
export function computeMoveAccuracy(deltaWinPct: number): number {
  const safeDelta = Math.max(0, deltaWinPct);
  const acc = 103.1668 * Math.exp(-0.04354 * safeDelta) - 3.1669;
  return clamp(0, 100, acc);
}

function stdDev(values: number[]): number {
  if (values.length <= 1) return 0;
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance =
    values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Lichess Game Accuracy%: average of sliding-window volatility-weighted mean
 * and harmonic mean (each individual accuracy floored at 0.01).
 */
export function computeGameAccuracy(
  winPctByPly: number[],
  entries: { ply: number; accuracy: number; isBook: boolean }[],
  totalPlies: number,
): number | null {
  const nonBook = entries.filter((e) => !e.isBook);
  if (nonBook.length === 0) {
    return entries.length > 0 ? 100 : null;
  }

  const windowSize = clamp(2, 8, Math.floor(totalPlies / 10));

  let weightedSum = 0;
  let weightTotal = 0;
  let reciprocalSum = 0;

  for (const entry of nonBook) {
    const end = Math.min(winPctByPly.length, entry.ply + 1);
    const start = Math.max(0, end - windowSize);
    const windowValues = winPctByPly.slice(start, end);
    const volatility = clamp(0.5, 12, stdDev(windowValues));

    weightedSum += entry.accuracy * volatility;
    weightTotal += volatility;
    reciprocalSum += 1 / Math.max(0.01, entry.accuracy);
  }

  const weightedMean = weightTotal > 0 ? weightedSum / weightTotal : 0;
  const harmonicMean = nonBook.length / reciprocalSum;
  return clamp(0, 100, (weightedMean + harmonicMean) / 2);
}

export function computeAcpl(
  losses: { cpLoss: number; isBook: boolean }[],
): number | null {
  const nonBook = losses.filter((l) => !l.isBook);
  if (nonBook.length === 0) return null;
  const sum = nonBook.reduce((acc, item) => acc + item.cpLoss, 0);
  return Math.round(sum / nonBook.length);
}

export function computeMoverCpLoss(
  evalBefore: NormalizedEval,
  evalAfter: NormalizedEval,
  mover: "w" | "b",
): number {
  const before = evalToClampedCp(evalBefore);
  const after = evalToClampedCp(evalAfter);
  const raw = mover === "w" ? before - after : after - before;
  return Math.max(0, raw);
}

export function computeGapOver2ndWinPct(
  multiPvLines: EnginePvLine[] | undefined,
  mover: "w" | "b",
): number | undefined {
  if (!multiPvLines || multiPvLines.length < 2) return undefined;
  const first = multiPvLines.find((l) => l.multipv === 1) ?? multiPvLines[0];
  const second = multiPvLines.find((l) => l.multipv === 2) ?? multiPvLines[1];
  if (!first || !second) return undefined;
  const firstWin = evalToMoverWinPct(first, mover);
  const secondWin = evalToMoverWinPct(second, mover);
  return Math.max(0, firstWin - secondWin);
}

export function hasUniqueForcedMate(
  multiPvLines: EnginePvLine[] | undefined,
  mover: "w" | "b",
): boolean {
  if (!multiPvLines || multiPvLines.length < 2) return false;
  const first = multiPvLines.find((l) => l.multipv === 1) ?? multiPvLines[0];
  const second = multiPvLines.find((l) => l.multipv === 2) ?? multiPvLines[1];
  if (!first || !second) return false;
  return isMateForMover(first, mover) && !isMateForMover(second, mover);
}

/**
 * Computes material balance (mover minus opponent) excluding kings.
 */
export function getMaterialBalance(fen: string, mover: "w" | "b"): number {
  const board = fen.trim().split(/\s+/)[0] ?? "";
  let total = 0;
  for (const ch of board) {
    const lower = ch.toLowerCase() as PieceSymbol;
    const value = PIECE_VALUES[lower];
    if (!value) continue;
    const isWhite = ch === ch.toUpperCase();
    const isMover = mover === "w" ? isWhite : !isWhite;
    total += isMover ? value : -value;
  }
  return total;
}

/**
 * Evaluates a greedy immediate recapture chain on `square` (static exchange)
 * starting from the side to move in `fen`, returning settled balance from
 * `perspective`'s point of view.
 */
function settleSquareExchanges(
  fen: string,
  square: string,
  perspective: "w" | "b",
  depthLimit = 6,
): number {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return getMaterialBalance(fen, perspective);
  }

  let currentBest = getMaterialBalance(chess.fen(), perspective);
  const frames: { balance: number; isPerspective: boolean }[] = [
    { balance: currentBest, isPerspective: chess.turn() === perspective },
  ];

  for (let d = 0; d < depthLimit; d += 1) {
    const side = chess.turn();
    const captures = chess
      .moves({ verbose: true })
      .filter((m) => m.to === square && (m.captured !== undefined || m.flags.includes("e")));
    if (captures.length === 0) break;

    // Choose least valuable attacker first (classic SEE ordering).
    captures.sort((a, b) => PIECE_VALUES[a.piece] - PIECE_VALUES[b.piece]);
    const pick = captures[0];
    chess.move(pick);
    frames.push({
      balance: getMaterialBalance(chess.fen(), perspective),
      isPerspective: chess.turn() === perspective,
    });
    void side;
  }

  // Minimax backward pass: each side may choose to stand pat.
  currentBest = frames[frames.length - 1].balance;
  for (let i = frames.length - 2; i >= 0; i -= 1) {
    const standPat = frames[i].balance;
    currentBest = frames[i].isPerspective
      ? Math.max(standPat, currentBest)
      : Math.min(standPat, currentBest);
  }
  return currentBest;
}

/**
 * Detects an objective non-pawn sacrifice on `moveUci`:
 * either the moved non-pawn piece or another newly en-prise friendly non-pawn
 * piece can be captured immediately leaving the mover down >= 2 material points
 * after static exchanges on that square (excluding equal trades).
 */
export function isObjectiveNonPawnSacrifice(
  preFen: string,
  moveUci: string,
  postFen: string,
  mover: "w" | "b",
): boolean {
  let preChess: Chess;
  let postChess: Chess;
  try {
    preChess = new Chess(preFen);
    postChess = new Chess(postFen);
  } catch {
    return false;
  }

  const from = moveUci.slice(0, 2);
  const to = moveUci.slice(2, 4);
  const movedPiece = preChess.get(from as Parameters<Chess["get"]>[0]);
  if (!movedPiece) return false;

  const postMoves = postChess.moves({ verbose: true });
  if (postMoves.length === 0) return false; // Checkmate / stalemate is not a capture sacrifice.

  const baseBalance = getMaterialBalance(preFen, mover);
  const candidateSquares = new Set<string>();

  for (const oppMove of postMoves) {
    if (!oppMove.captured) continue;
    if (oppMove.captured === "p" || oppMove.captured === "k") continue;
    candidateSquares.add(oppMove.to);
  }

  if (candidateSquares.size === 0) return false;

  for (const sq of candidateSquares) {
    const settledAfter = settleSquareExchanges(postFen, sq, mover);
    const lossAfter = baseBalance - settledAfter;
    if (lossAfter < 2) continue;

    // Direct sacrifice of the moved non-pawn piece.
    if (sq === to && movedPiece.type !== "p" && movedPiece.type !== "k") {
      return true;
    }

    // Another friendly non-pawn piece newly left en prise (not already losing >= 2 pre-move).
    const preTarget = preChess.get(sq as Parameters<Chess["get"]>[0]);
    if (
      preTarget &&
      preTarget.color === mover &&
      preTarget.type !== "p" &&
      preTarget.type !== "k"
    ) {
      // Simulate opponent's turn on preFen only if not in check.
      const preParts = preFen.split(/\s+/);
      preParts[1] = mover === "w" ? "b" : "w";
      preParts[3] = "-";
      const swappedFen = preParts.join(" ");
      let preLoss = 0;
      try {
        const preOppSettled = settleSquareExchanges(swappedFen, sq, mover);
        preLoss = baseBalance - preOppSettled;
      } catch {
        preLoss = 0;
      }
      if (lossAfter - preLoss >= 2) {
        return true;
      }
    }
  }

  return false;
}

export interface MaterialStats {
  whiteNonKingPoints: number;
  blackNonKingPoints: number;
  minorMajorPieces: number;
  bothQueensPresent: boolean;
}

export function getMaterialStats(fen: string): MaterialStats {
  const board = fen.trim().split(/\s+/)[0] ?? "";
  let whiteNonKingPoints = 0;
  let blackNonKingPoints = 0;
  let minorMajorPieces = 0;
  let whiteQueen = false;
  let blackQueen = false;

  for (const ch of board) {
    const lower = ch.toLowerCase() as PieceSymbol;
    const val = PIECE_VALUES[lower];
    if (!val) continue;
    const isWhite = ch === ch.toUpperCase();
    if (isWhite) {
      whiteNonKingPoints += val;
      if (lower === "q") whiteQueen = true;
    } else {
      blackNonKingPoints += val;
      if (lower === "q") blackQueen = true;
    }
    if (lower !== "p") {
      minorMajorPieces += 1;
    }
  }

  return {
    whiteNonKingPoints,
    blackNonKingPoints,
    minorMajorPieces,
    bothQueensPresent: whiteQueen && blackQueen,
  };
}

/**
 * Purely objective game phase divider matching the specification.
 */
export function assignGamePhases(
  moves: { fenAfter: string; moveNumber: number; isBook: boolean }[],
): GamePhase[] {
  const phases: GamePhase[] = [];
  let enteredMiddlegame = false;
  let enteredEndgame = false;

  for (const m of moves) {
    const stats = getMaterialStats(m.fenAfter);
    const isEndgameCondition =
      stats.whiteNonKingPoints <= 13 ||
      stats.blackNonKingPoints <= 13 ||
      stats.minorMajorPieces <= 6;

    if (enteredEndgame || isEndgameCondition) {
      enteredEndgame = true;
      enteredMiddlegame = true;
      phases.push("endgame");
      continue;
    }

    const isOpeningCondition =
      m.isBook ||
      (!enteredMiddlegame &&
        m.moveNumber <= 10 &&
        stats.bothQueensPresent &&
        stats.minorMajorPieces >= 6);

    if (isOpeningCondition && !enteredMiddlegame) {
      phases.push("opening");
    } else {
      enteredMiddlegame = true;
      phases.push("middlegame");
    }
  }

  return phases;
}

export interface ClassifyMoveInput {
  mover: "w" | "b";
  ply: number;
  playedUci: string;
  bestMoveUci?: string;
  legalMovesCount: number;
  evalBefore: NormalizedEval;
  evalAfter: NormalizedEval;
  winPctBeforeMover: number;
  winPctAfterMover: number;
  deltaWinPct: number;
  isBookMatch: boolean;
  gapOver2ndWinPct?: number;
  uniqueMate?: boolean;
  isSacrifice: boolean;
  isTrivialCapture?: boolean;
}

/**
 * Returns true if the played move is either:
 *  - a direct recapture on the exact square the opponent just moved to, OR
 *  - a capture of an opponent piece undefended on the pre-move board (not delivering mate).
 */
export function isTrivialRecaptureOrFreeCapture(
  fenBefore: string,
  moveUci: string,
  prevMoveTo?: string,
): boolean {
  let preChess: Chess;
  try {
    preChess = new Chess(fenBefore);
  } catch {
    return false;
  }

  const from = moveUci.slice(0, 2);
  const to = moveUci.slice(2, 4);
  const promotion = moveUci.length > 4 ? moveUci[4] : undefined;

  let moved;
  try {
    moved = preChess.move({ from, to, promotion });
  } catch {
    return false;
  }

  if (!moved || !moved.captured) return false;
  if (preChess.isCheckmate()) return false;

  // 1. Direct recapture on the square the opponent just moved to.
  if (prevMoveTo && moved.to === prevMoveTo) {
    return true;
  }

  // 2. Free hanging-piece capture: square was not defended by any opponent piece pre-move.
  try {
    const checkPre = new Chess(fenBefore);
    const opponent = moved.color === "w" ? "b" : "w";
    const sq = moved.to as Parameters<Chess["isAttacked"]>[0];
    if (!checkPre.isAttacked(sq, opponent)) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

/**
 * Strict 10-class objective priority classifier.
 */
export function classifyMove(input: ClassifyMoveInput): MoveClassification {
  const {
    mover,
    ply,
    playedUci,
    bestMoveUci,
    legalMovesCount,
    evalBefore,
    evalAfter,
    winPctBeforeMover,
    winPctAfterMover,
    deltaWinPct,
    isBookMatch,
    gapOver2ndWinPct,
    uniqueMate = false,
    isSacrifice,
    isTrivialCapture = false,
  } = input;

  // 1. book
  if (isBookMatch && ply <= 24 && deltaWinPct < 5) {
    return "book";
  }

  const wasMatedBefore = isMateAgainstMover(evalBefore, mover);
  const allowsMateAfter = isMateAgainstMover(evalAfter, mover);
  const hadMateBefore = isMateForMover(evalBefore, mover);
  const keepsMateAfter = isMateForMover(evalAfter, mover);

  // 2. blunder (mate allowed / mate thrown into <=42 / >=14% drop into <=40)
  if (
    (!wasMatedBefore && allowsMateAfter) ||
    (hadMateBefore && !keepsMateAfter && winPctAfterMover <= 42) ||
    (deltaWinPct >= 14.0 && winPctAfterMover <= 40.0)
  ) {
    return "blunder";
  }

  // 3. miss (clear winning chance failed to convert without becoming dead lost)
  const hadClearWin = winPctBeforeMover >= 70 || hadMateBefore;
  if (
    hadClearWin &&
    ((hadMateBefore &&
      !keepsMateAfter &&
      winPctAfterMover > 40 &&
      winPctAfterMover < 85) ||
      (deltaWinPct >= 10 && winPctAfterMover > 40 && winPctAfterMover < 65))
  ) {
    return "miss";
  }

  // 4. blunder (high-drop fallback >= 18%)
  if (deltaWinPct >= 18.0) {
    return "blunder";
  }

  // 5. mistake (9.0 <= deltaWinPct < 18.0)
  if (deltaWinPct >= 9.0) {
    return "mistake";
  }

  // 6. inaccuracy (5.0 <= deltaWinPct < 9.0)
  if (deltaWinPct >= 5.0) {
    return "inaccuracy";
  }

  // 7. brilliant
  if (
    legalMovesCount > 1 &&
    deltaWinPct <= 1.5 &&
    winPctBeforeMover < 92 &&
    winPctAfterMover >= 48 &&
    ((gapOver2ndWinPct !== undefined && gapOver2ndWinPct >= 6) || uniqueMate) &&
    isSacrifice
  ) {
    return "brilliant";
  }

  // 8. great (non-trivial only good move; blocks routine recaptures & free captures)
  if (
    legalMovesCount > 1 &&
    !isTrivialCapture &&
    deltaWinPct <= 1.5 &&
    winPctBeforeMover < 88 &&
    winPctAfterMover >= 45 &&
    ((gapOver2ndWinPct !== undefined && gapOver2ndWinPct >= 15) || uniqueMate)
  ) {
    return "great";
  }

  // 9. best
  if (
    legalMovesCount === 1 ||
    (bestMoveUci !== undefined && playedUci === bestMoveUci) ||
    deltaWinPct <= 0.5
  ) {
    return "best";
  }

  // 10. excellent
  if (deltaWinPct > 0.5 && deltaWinPct <= 2.0) {
    return "excellent";
  }

  // 11. good
  return "good";
}
