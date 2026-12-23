"use client";

import { useEffect, useMemo, useState } from "react";
import {
  canQueryTablebase,
  countPieces,
  fetchTablebase,
  type TablebaseResult,
} from "@/lib/chess/tablebase";

export type TablebaseState =
  | {
      status: "ineligible";
      pieces: number;
      reason: "too-many-pieces" | "castling-rights" | "invalid";
    }
  | { status: "loading"; pieces: number }
  | { status: "unavailable"; pieces: number }
  | { status: "ready"; pieces: number; data: TablebaseResult };

interface TablebaseSnapshot {
  fen: string;
  data: TablebaseResult | null;
}

export function useTablebase(fen: string): TablebaseState {
  const eligible = canQueryTablebase(fen);
  const [snapshot, setSnapshot] = useState<TablebaseSnapshot | null>(null);

  useEffect(() => {
    if (!eligible) {
      let cancelled = false;
      queueMicrotask(() => {
        if (!cancelled) {
          setSnapshot((prev) => (prev === null ? prev : null));
        }
      });
      return () => {
        cancelled = true;
      };
    }

    const controller = new AbortController();
    fetchTablebase(fen, controller.signal).then((data) => {
      if (!controller.signal.aborted) {
        setSnapshot({ fen, data });
      }
    });

    return () => controller.abort();
  }, [fen, eligible]);

  return useMemo<TablebaseState>(() => {
    const pieces = countPieces(fen);
    const castling = fen.trim().split(/\s+/)[2] ?? "-";

    if (!eligible) {
      const reason =
        pieces > 7
          ? "too-many-pieces"
          : castling !== "-"
            ? "castling-rights"
            : "invalid";
      return { status: "ineligible", pieces, reason };
    }

    if (snapshot?.fen !== fen) {
      return { status: "loading", pieces };
    }

    if (!snapshot.data) {
      return { status: "unavailable", pieces };
    }

    return { status: "ready", pieces, data: snapshot.data };
  }, [fen, eligible, snapshot]);
}
