import type { TablebaseCategory } from "@/lib/chess/tablebase";

export type ReviewPreset = "fast" | "deep" | "ultra";

export interface ReviewPresetConfig {
  id: ReviewPreset;
  pass1Nodes: number;
  pass2Nodes: number;
  pass2MultiPv: 2 | 3;
  pass2MaxPlies: number;
}

export const REVIEW_PRESET_CONFIG: Record<ReviewPreset, ReviewPresetConfig> = {
  fast: {
    id: "fast",
    pass1Nodes: 50_000,
    pass2Nodes: 100_000,
    pass2MultiPv: 2,
    pass2MaxPlies: 12,
  },
  deep: {
    id: "deep",
    pass1Nodes: 150_000,
    pass2Nodes: 300_000,
    pass2MultiPv: 3,
    pass2MaxPlies: 16,
  },
  ultra: {
    id: "ultra",
    pass1Nodes: 400_000,
    pass2Nodes: 750_000,
    pass2MultiPv: 3,
    pass2MaxPlies: 20,
  },
};

export const REVIEW_PRESET_NODES: Record<ReviewPreset, number> = {
  fast: REVIEW_PRESET_CONFIG.fast.pass1Nodes,
  deep: REVIEW_PRESET_CONFIG.deep.pass1Nodes,
  ultra: REVIEW_PRESET_CONFIG.ultra.pass1Nodes,
};

export type MoveClassification =
  | "book"
  | "brilliant"
  | "great"
  | "best"
  | "excellent"
  | "good"
  | "inaccuracy"
  | "mistake"
  | "miss"
  | "blunder";

export const CLASSIFICATION_ORDER: MoveClassification[] = [
  "brilliant",
  "great",
  "best",
  "excellent",
  "good",
  "book",
  "inaccuracy",
  "mistake",
  "miss",
  "blunder",
];

export interface ClassificationMeta {
  id: MoveClassification;
  glyph: string;
  color: string;
  textColor: string;
}

export const CLASSIFICATION_META: Record<
  MoveClassification,
  ClassificationMeta
> = {
  book: { id: "book", glyph: "", color: "#A88865", textColor: "#FFFFFF" },
  brilliant: {
    id: "brilliant",
    glyph: "!!",
    color: "#1BADA6",
    textColor: "#FFFFFF",
  },
  great: { id: "great", glyph: "!", color: "#5C8BB0", textColor: "#FFFFFF" },
  best: { id: "best", glyph: "★", color: "#81B64C", textColor: "#FFFFFF" },
  excellent: {
    id: "excellent",
    glyph: "✓",
    color: "#96BC4B",
    textColor: "#FFFFFF",
  },
  good: { id: "good", glyph: "•", color: "#96AF8B", textColor: "#FFFFFF" },
  inaccuracy: {
    id: "inaccuracy",
    glyph: "?!",
    color: "#F7C631",
    textColor: "#1B1E1C",
  },
  mistake: {
    id: "mistake",
    glyph: "?",
    color: "#E6912C",
    textColor: "#FFFFFF",
  },
  miss: { id: "miss", glyph: "✕", color: "#FF7769", textColor: "#FFFFFF" },
  blunder: {
    id: "blunder",
    glyph: "??",
    color: "#CA3431",
    textColor: "#FFFFFF",
  },
};

export interface NormalizedEval {
  /** Centipawns from White's perspective. */
  whiteCp?: number;
  /** Mate in N from White's perspective (+N = White mates, -N = Black mates, 0 = checkmated). */
  whiteMate?: number;
  /** Set when whiteMate === 0 so checkmate side is unambiguous. */
  matedSide?: "w" | "b";
}

export interface EnginePvLine extends NormalizedEval {
  multipv: number;
  depth: number;
  nodes: number;
  bestMoveUci?: string;
  pvUci: string[];
  pvSan: string[];
}

export type EvalSource = "stockfish" | "tablebase" | "terminal" | "book";

export interface TablebaseSnapshotMeta {
  category: TablebaseCategory;
  dtm: number | null;
  dtz: number | null;
}

export interface EvaluatedPosition {
  fen: string;
  eval: NormalizedEval;
  winPctWhite: number;
  depth: number;
  nodes: number;
  bestMoveUci?: string;
  bestLineUci: string[];
  bestLineSan: string[];
  /** MultiPV lines when Pass 2 analyzed this position (up to 3 lines). */
  multiPvLines?: EnginePvLine[];
  source: EvalSource;
  tablebase?: TablebaseSnapshotMeta;
}

export type GamePhase = "opening" | "middlegame" | "endgame";

export type MaterialPieceKind = "pawn" | "minor" | "rook" | "queen";

export type FactCallout =
  | { kind: "best_move"; san: string; evalText: string }
  | { kind: "allows_mate"; moves: number }
  | { kind: "missed_mate"; moves: number }
  | { kind: "finds_mate"; moves: number }
  | {
      kind: "only_good_move";
      bestEval: string;
      secondEval: string;
      secondSan: string;
    }
  | { kind: "pv_material_loss"; piece: MaterialPieceKind }
  | { kind: "pv_material_win"; piece: MaterialPieceKind }
  | {
      kind: "tablebase_shift";
      from: TablebaseCategory;
      to: TablebaseCategory;
    };

export interface ReviewedMove {
  ply: number;
  moveNumber: number;
  mover: "w" | "b";
  san: string;
  uci: string;
  from: string;
  to: string;
  fenBefore: string;
  fenAfter: string;
  phase: GamePhase;
  legalMovesCount: number;
  classification: MoveClassification;
  winPctBeforeMover: number;
  winPctAfterMover: number;
  deltaWinPct: number;
  moveAccuracy: number;
  evalBefore: NormalizedEval;
  evalAfter: NormalizedEval;
  winPctWhiteAfter: number;
  bestMoveUci?: string;
  bestMoveSan?: string;
  bestLineUci: string[];
  bestLineSan: string[];
  refutationLineUci: string[];
  refutationLineSan: string[];
  multiPvLines?: EnginePvLine[];
  depth: number;
  nodes: number;
  source: EvalSource;
  gapOver2ndWinPct?: number;
  isSacrifice: boolean;
  isBook: boolean;
  opening?: { eco: string; name: string };
  facts: FactCallout[];
}

export interface PhaseAccuracy {
  phase: GamePhase;
  white: number | null;
  black: number | null;
  moveCount: number;
}

export interface GameReviewResult {
  gameSignature: string;
  preset: ReviewPreset;
  nodesPerPosition: number;
  initialFen: string;
  opening: { eco: string; name: string } | null;
  positions: EvaluatedPosition[];
  moves: ReviewedMove[];
  whiteAccuracy: number | null;
  blackAccuracy: number | null;
  whiteAcpl: number | null;
  blackAcpl: number | null;
  phases: PhaseAccuracy[];
  counts: {
    white: Record<MoveClassification, number>;
    black: Record<MoveClassification, number>;
  };
  keyMomentPlies: number[];
  completedAt: number;
}

export interface DeepPositionResult {
  fen: string;
  preset: ReviewPreset;
  nodesBudget: number;
  achievedDepth: number;
  achievedNodes: number;
  lines: EnginePvLine[];
  gapOver2ndWinPct: number | null;
}

export interface ReviewProgress {
  phase: "pass1" | "pass2" | "finalizing";
  current: number;
  total: number;
  percent: number;
  estimatedRemainingSec?: number;
}

export interface PreviewStep {
  san: string;
  uci: string;
  from: string;
  to: string;
  fen: string;
}

export interface LinePreviewState {
  kind: "best" | "refutation";
  sourcePly: number;
  baseFen: string;
  steps: PreviewStep[];
  /** 0 = base position, 1..steps.length = after step k-1 */
  stepIndex: number;
}

export interface RetryEvalResult {
  accepted: boolean;
  uci: string;
  san: string;
  deltaWinPct: number;
  evalAfter: NormalizedEval;
  moveAccuracy: number;
  bestMoveSan?: string;
}
