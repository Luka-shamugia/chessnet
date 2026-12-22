import { Chess } from "chess.js";

export interface MoveEntry {
  ply: number; // 1-based half-move index
  san: string;
  from: string;
  to: string;
  fen: string; // FEN after this move
}

export interface ParsedGame {
  initialFen: string;
  moves: MoveEntry[];
  pgn: string;
}

export type ImportErrorCode =
  | "empty_fen"
  | "invalid_fen"
  | "empty_pgn"
  | "invalid_pgn";

export type ParseResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ImportErrorCode };

export const STARTING_FEN =
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export function parseFen(input: string): ParseResult<ParsedGame> {
  const trimmed = input.trim();
  if (!trimmed) {
    return { ok: false, error: "empty_fen" };
  }

  try {
    const chess = new Chess(trimmed);
    return {
      ok: true,
      data: {
        initialFen: chess.fen(),
        moves: [],
        pgn: chess.pgn(),
      },
    };
  } catch {
    return {
      ok: false,
      error: "invalid_fen",
    };
  }
}

export function parsePgn(input: string): ParseResult<ParsedGame> {
  const trimmed = input.trim();
  if (!trimmed) {
    return { ok: false, error: "empty_pgn" };
  }

  try {
    const chess = new Chess();
    chess.loadPgn(trimmed);
    const verboseMoves = chess.history({ verbose: true });
    const initialFen =
      verboseMoves.length > 0 ? verboseMoves[0].before : chess.fen();

    const moves: MoveEntry[] = verboseMoves.map((move, index) => ({
      ply: index + 1,
      san: move.san,
      from: move.from,
      to: move.to,
      fen: move.after,
    }));

    return {
      ok: true,
      data: {
        initialFen,
        moves,
        pgn: chess.pgn(),
      },
    };
  } catch {
    return {
      ok: false,
      error: "invalid_pgn",
    };
  }
}

export function exportPgn(
  initialFen: string,
  moves: MoveEntry[],
  upToPly = moves.length,
): string {
  const chess = new Chess(initialFen);
  const limit = Math.max(0, Math.min(upToPly, moves.length));
  for (let i = 0; i < limit; i++) {
    chess.move(moves[i].san);
  }
  return chess.pgn();
}
