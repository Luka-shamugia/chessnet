import type { Chess } from "chess.js";
import type { Key } from "@lichess-org/chessground/types";

export interface UciMove {
  from: string;
  to: string;
  promotion?: string;
}

const UCI_PATTERN = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

export function getLegalDests(chess: Chess): Map<Key, Key[]> {
  const dests = new Map<Key, Key[]>();
  const moves = chess.moves({ verbose: true });

  for (const move of moves) {
    const from = move.from as Key;
    const to = move.to as Key;
    const list = dests.get(from);
    if (list) {
      list.push(to);
    } else {
      dests.set(from, [to]);
    }
  }

  return dests;
}

export function parseUciMove(uci: string): UciMove | null {
  const normalized = uci.trim().toLowerCase();
  if (!UCI_PATTERN.test(normalized)) return null;

  return {
    from: normalized.slice(0, 2),
    to: normalized.slice(2, 4),
    promotion: normalized[4],
  };
}

export function formatMovePrefix(initialFen: string, idx: number): string {
  const parts = initialFen.trim().split(/\s+/);
  const startBlack = parts[1] === "b";
  const startMoveNum = Number(parts[5]) || 1;
  const absPly = idx + (startBlack ? 1 : 0);
  const moveNum = startMoveNum + Math.floor(absPly / 2);

  if (absPly % 2 === 0) return `${moveNum}. `;
  if (idx === 0 && startBlack) return `${moveNum}... `;
  return "";
}
