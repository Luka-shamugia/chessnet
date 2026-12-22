export type TablebaseCategory =
  | "win"
  | "maybe-win"
  | "cursed-win"
  | "draw"
  | "blessed-loss"
  | "maybe-loss"
  | "loss"
  | "unknown"
  | "checkmate"
  | "stalemate";

export interface TablebaseMove {
  uci: string;
  san: string;
  zeroing: boolean;
  checkmate: boolean;
  stalemate: boolean;
  insufficient_material: boolean;
  /** Category of the resulting position from the opponent's perspective. */
  category: TablebaseCategory;
  dtz: number | null;
  dtm: number | null;
}

export interface TablebaseResult {
  category: TablebaseCategory;
  dtz: number | null;
  dtm: number | null;
  checkmate: boolean;
  stalemate: boolean;
  insufficient_material: boolean;
  moves: TablebaseMove[];
}

export function countPieces(fen: string): number {
  const board = fen.trim().split(/\s+/)[0] ?? "";
  return board.match(/[pnbrqkPNBRQK]/g)?.length ?? 0;
}

export function canQueryTablebase(fen: string): boolean {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 3) return false;
  const pieces = countPieces(fen);
  const castling = parts[2];
  // Syzygy covers positions with <= 7 pieces and no castling rights
  return pieces >= 2 && pieces <= 7 && castling === "-";
}

/** Converts a move's post-ply category (opponent's turn) to the mover's perspective. */
export function invertCategory(category: TablebaseCategory): TablebaseCategory {
  switch (category) {
    case "win":
      return "loss";
    case "maybe-win":
      return "maybe-loss";
    case "cursed-win":
      return "blessed-loss";
    case "blessed-loss":
      return "cursed-win";
    case "maybe-loss":
      return "maybe-win";
    case "loss":
      return "win";
    default:
      return category;
  }
}

export async function fetchTablebase(
  fen: string,
  signal?: AbortSignal,
): Promise<TablebaseResult | null> {
  if (!canQueryTablebase(fen)) return null;

  try {
    const url = `https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`;
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const data = (await res.json()) as TablebaseResult;
    return data;
  } catch {
    // Aborted request or network failure
    return null;
  }
}
