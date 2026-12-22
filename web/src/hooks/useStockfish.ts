"use client";

import { useEffect, useRef, useState } from "react";
import { StockfishEngine, type EngineEval } from "@/lib/chess/engine";

const EMPTY_EVAL: EngineEval = { depth: 0 };

interface EvalSnapshot {
  fen: string;
  info: EngineEval;
}

export function useStockfish(fen: string | null, depth = 14): EngineEval {
  const engineRef = useRef<StockfishEngine | null>(null);
  const activeFenRef = useRef<string | null>(null);
  const [snapshot, setSnapshot] = useState<EvalSnapshot | null>(null);

  useEffect(() => {
    const engine = new StockfishEngine();
    engineRef.current = engine;

    engine.init((info) => {
      const targetFen = activeFenRef.current;
      if (!targetFen) return;
      setSnapshot({ fen: targetFen, info });
    });

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    activeFenRef.current = fen;
    if (!fen) return;
    engineRef.current?.evaluate(fen, depth);
  }, [fen, depth]);

  if (!fen || snapshot?.fen !== fen) return EMPTY_EVAL;
  return snapshot.info;
}
