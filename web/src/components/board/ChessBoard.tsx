"use client";

import { useEffect, useRef } from "react";
import { Chessground } from "@lichess-org/chessground";
import type { Api } from "@lichess-org/chessground/api";
import type { Color, Key } from "@lichess-org/chessground/types";
import "@lichess-org/chessground/assets/chessground.base.css";
import "@lichess-org/chessground/assets/chessground.brown.css";
import "@lichess-org/chessground/assets/chessground.cburnett.css";

export interface ChessBoardProps {
  fen: string;
  orientation?: Color;
  turnColor?: Color;
  lastMove?: [Key, Key];
  dests?: Map<Key, Key[]>;
  check?: Color | boolean;
  movableColor?: "white" | "black" | "both";
  viewOnly?: boolean;
  coordinates?: boolean;
  animate?: boolean;
  onMove?: (from: Key, to: Key) => boolean | void;
}

export function ChessBoard({
  fen,
  orientation = "white",
  turnColor = "white",
  lastMove,
  dests,
  check = false,
  movableColor = "both",
  viewOnly = false,
  coordinates = true,
  animate = true,
  onMove,
}: ChessBoardProps) {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<Api | null>(null);
  const onMoveRef = useRef(onMove);
  const fenRef = useRef(fen);
  const isInitialSetRef = useRef(true);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    onMoveRef.current = onMove;
    fenRef.current = fen;
  }, [onMove, fen]);

  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;

    const api = Chessground(el, {
      animation: { enabled: false },
      movable: {
        free: false,
        events: {
          after: (orig, dest) => {
            const accepted = onMoveRef.current?.(orig, dest);
            if (accepted === false) {
              api.set({ fen: fenRef.current });
            }
          },
        },
      },
    });

    apiRef.current = api;
    isInitialSetRef.current = true;

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      api.destroy();
      apiRef.current = null;
      isInitialSetRef.current = true;
    };
  }, []);

  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const isInitial = isInitialSetRef.current;
    const shouldAnimate = animate && !isInitial;

    api.set({
      fen,
      orientation,
      turnColor,
      lastMove,
      check,
      viewOnly,
      coordinates,
      animation: { enabled: shouldAnimate },
      movable: {
        free: false,
        color: viewOnly ? undefined : movableColor,
        dests: viewOnly ? new Map() : dests,
      },
    });

    isInitialSetRef.current = false;

    if (!shouldAnimate && animate) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        apiRef.current?.set({ animation: { enabled: true } });
      });
    }

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [
    fen,
    orientation,
    turnColor,
    lastMove,
    dests,
    check,
    movableColor,
    viewOnly,
    coordinates,
    animate,
  ]);

  return (
    <div className="relative aspect-square w-full self-start">
      <div ref={boardRef} className="h-full w-full" />
    </div>
  );
}
