"use client";

import { useEffect, useRef, useState } from "react";
import { getBotLevelConfig } from "@/lib/chess/bot";
import { StockfishEngine } from "@/lib/chess/engine";

const MIN_THINK_DELAY_MS = 250;

export interface UseStockfishPlayerOptions {
  fen: string;
  level: number;
  enabled: boolean;
  requestKey: string;
  onMove: (uci: string) => void;
}

export type EnginePlayerErrorCode = "no_legal_move";

export interface UseStockfishPlayerResult {
  error: EnginePlayerErrorCode | null;
}

interface ErrorSnapshot {
  requestKey: string;
  code: EnginePlayerErrorCode;
}

export function useStockfishPlayer({
  fen,
  level,
  enabled,
  requestKey,
  onMove,
}: UseStockfishPlayerOptions): UseStockfishPlayerResult {
  const engineRef = useRef<StockfishEngine | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onMoveRef = useRef(onMove);
  const [errorSnapshot, setErrorSnapshot] = useState<ErrorSnapshot | null>(
    null,
  );

  useEffect(() => {
    onMoveRef.current = onMove;
  }, [onMove]);

  useEffect(() => {
    const engine = new StockfishEngine();
    engineRef.current = engine;
    engine.init();

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    const engine = engineRef.current;
    if (!enabled || !engine) {
      engine?.cancel();
      return;
    }

    let cancelled = false;
    const startedAt = performance.now();
    const config = getBotLevelConfig(level);

    engine.requestMove(
      fen,
      {
        skillLevel: config.skillLevel,
        depth: config.depth,
        movetimeMs: config.movetimeMs,
      },
      (bestMove) => {
        if (cancelled) return;

        if (!bestMove) {
          setErrorSnapshot({
            requestKey,
            code: "no_legal_move",
          });
          return;
        }

        const elapsed = performance.now() - startedAt;
        const remaining = Math.max(0, MIN_THINK_DELAY_MS - elapsed);

        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          if (!cancelled) {
            onMoveRef.current(bestMove);
          }
        }, remaining);
      },
    );

    return () => {
      cancelled = true;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      engine.cancel();
    };
  }, [enabled, fen, level, requestKey]);

  return {
    error:
      errorSnapshot?.requestKey === requestKey ? errorSnapshot.code : null,
  };
}
