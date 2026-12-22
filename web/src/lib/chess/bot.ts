import { Chess } from "chess.js";
import type { Color } from "@lichess-org/chessground/types";
import type { MoveEntry } from "./pgn";

export const BOT_LEVEL_MIN = 0;
export const BOT_LEVEL_MAX = 20;
export const DEFAULT_BOT_LEVEL = 5;

export type PlayerColorChoice = Color | "random";

export type BotTierKey =
  | "beginner"
  | "casual"
  | "intermediate"
  | "advanced"
  | "master"
  | "grandmaster";

export interface BotLevelConfig {
  level: number;
  tier: BotTierKey;
  label: string;
  skillLevel: number;
  depth: number;
  movetimeMs: number;
}

export type GameOutcome =
  | { status: "playing" }
  | { status: "checkmate"; winner: Color }
  | { status: "stalemate" }
  | { status: "threefold" }
  | { status: "fifty-move" }
  | { status: "insufficient" }
  | { status: "draw" };

export function clampSkillLevel(level: number): number {
  const rounded = Math.round(
    Number.isFinite(level) ? level : DEFAULT_BOT_LEVEL,
  );
  return Math.max(BOT_LEVEL_MIN, Math.min(BOT_LEVEL_MAX, rounded));
}

function getTierKey(level: number): BotTierKey {
  if (level <= 2) return "beginner";
  if (level <= 5) return "casual";
  if (level <= 9) return "intermediate";
  if (level <= 13) return "advanced";
  if (level <= 17) return "master";
  return "grandmaster";
}

function getTierLabel(level: number): string {
  if (level <= 2) return "Beginner";
  if (level <= 5) return "Casual";
  if (level <= 9) return "Intermediate";
  if (level <= 13) return "Advanced";
  if (level <= 17) return "Master";
  return "Grandmaster";
}

export function getBotLevelConfig(level: number): BotLevelConfig {
  const skillLevel = clampSkillLevel(level);

  let depth: number;
  let movetimeMs: number;

  if (skillLevel <= 1) {
    depth = 1;
    movetimeMs = 150;
  } else if (skillLevel <= 3) {
    depth = 2;
    movetimeMs = 200;
  } else if (skillLevel <= 5) {
    depth = 4;
    movetimeMs = 300;
  } else if (skillLevel <= 8) {
    depth = 6;
    movetimeMs = 450;
  } else if (skillLevel <= 11) {
    depth = 8;
    movetimeMs = 600;
  } else if (skillLevel <= 14) {
    depth = 11;
    movetimeMs = 800;
  } else if (skillLevel <= 17) {
    depth = 14;
    movetimeMs = 1000;
  } else {
    depth = 18;
    movetimeMs = 1200;
  }

  return {
    level: skillLevel,
    tier: getTierKey(skillLevel),
    label: getTierLabel(skillLevel),
    skillLevel,
    depth,
    movetimeMs,
  };
}

export function resolvePlayerColor(choice: PlayerColorChoice): Color {
  if (choice === "random") {
    return Math.random() < 0.5 ? "white" : "black";
  }
  return choice;
}

export function getGameOutcome(
  initialFen: string,
  moves: MoveEntry[],
  currentPly: number,
): GameOutcome {
  const chess = new Chess(initialFen);
  const limit = Math.max(0, Math.min(currentPly, moves.length));

  for (let i = 0; i < limit; i += 1) {
    try {
      chess.move(moves[i].san);
    } catch {
      break;
    }
  }

  if (chess.isCheckmate()) {
    const winner: Color = chess.turn() === "w" ? "black" : "white";
    return { status: "checkmate", winner };
  }
  if (chess.isStalemate()) return { status: "stalemate" };
  if (chess.isInsufficientMaterial()) return { status: "insufficient" };
  if (chess.isThreefoldRepetition()) return { status: "threefold" };
  if (chess.isDrawByFiftyMoves()) return { status: "fifty-move" };
  if (chess.isDraw()) return { status: "draw" };

  return { status: "playing" };
}

export function formatGameOutcome(outcome: GameOutcome): string {
  switch (outcome.status) {
    case "playing":
      return "";
    case "checkmate":
      return `Checkmate — ${outcome.winner === "white" ? "White" : "Black"} wins`;
    case "stalemate":
      return "Draw — Stalemate";
    case "threefold":
      return "Draw — Threefold repetition";
    case "fifty-move":
      return "Draw — 50-move rule";
    case "insufficient":
      return "Draw — Insufficient material";
    case "draw":
      return "Draw";
  }
}
