"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import type { Color, Key } from "@lichess-org/chessground/types";
import { getLegalDests, parseUciMove } from "@/lib/chess/board";
import {
  STARTING_FEN,
  exportPgn,
  parseFen,
  parsePgn,
  type ImportErrorCode,
  type MoveEntry,
} from "@/lib/chess/pgn";

interface GameState {
  initialFen: string;
  moves: MoveEntry[];
  ply: number;
}

export interface UseChessGameOptions {
  initialFen?: string;
  enableKeyboard?: boolean;
}

export function useChessGame(options: UseChessGameOptions = {}) {
  const { initialFen: defaultFen = STARTING_FEN, enableKeyboard = true } =
    options;

  const [game, setGame] = useState<GameState>(() => ({
    initialFen: defaultFen,
    moves: [],
    ply: 0,
  }));
  const [importError, setImportError] = useState<ImportErrorCode | null>(null);

  const gameRef = useRef<GameState>(game);

  const commit = useCallback((next: GameState) => {
    gameRef.current = next;
    setGame(next);
  }, []);

  const derived = useMemo(() => {
    const currentEntry = game.ply > 0 ? game.moves[game.ply - 1] : undefined;
    const currentFen = currentEntry ? currentEntry.fen : game.initialFen;
    const chess = new Chess(currentFen);
    const turn = chess.turn();
    const turnColor: Color = turn === "w" ? "white" : "black";
    const inCheck = chess.isCheck();

    return {
      currentFen,
      currentEntry,
      turn,
      turnColor,
      inCheck,
      checkColor: (inCheck ? turnColor : false) as Color | false,
      isGameOver: chess.isGameOver(),
      dests: getLegalDests(chess),
      lastMove: currentEntry
        ? ([currentEntry.from as Key, currentEntry.to as Key] as [Key, Key])
        : undefined,
    };
  }, [game]);

  const makeMove = useCallback(
    (from: string, to: string, promotion = "q"): MoveEntry | null => {
      const current = gameRef.current;
      const currentFen =
        current.ply === 0
          ? current.initialFen
          : current.moves[current.ply - 1].fen;
      const chess = new Chess(currentFen);

      let move;
      try {
        move = chess.move({ from, to, promotion });
      } catch {
        return null;
      }
      if (!move) return null;

      const nextMoves = current.moves.slice(0, current.ply);
      const entry: MoveEntry = {
        ply: nextMoves.length + 1,
        san: move.san,
        from: move.from,
        to: move.to,
        fen: move.after,
      };
      nextMoves.push(entry);

      setImportError(null);
      commit({
        initialFen: current.initialFen,
        moves: nextMoves,
        ply: nextMoves.length,
      });
      return entry;
    },
    [commit],
  );

  const playUci = useCallback(
    (uci: string): MoveEntry | null => {
      const parsed = parseUciMove(uci);
      if (!parsed) return null;
      return makeMove(parsed.from, parsed.to, parsed.promotion);
    },
    [makeMove],
  );

  const goToPly = useCallback(
    (ply: number) => {
      const current = gameRef.current;
      const clamped = Math.max(0, Math.min(ply, current.moves.length));
      if (clamped === current.ply) return;
      commit({ ...current, ply: clamped });
    },
    [commit],
  );

  const truncateToPly = useCallback(
    (ply: number) => {
      const current = gameRef.current;
      const clamped = Math.max(0, Math.min(ply, current.moves.length));
      const nextMoves = current.moves.slice(0, clamped);
      setImportError(null);
      commit({
        initialFen: current.initialFen,
        moves: nextMoves,
        ply: nextMoves.length,
      });
    },
    [commit],
  );
  const loadFen = useCallback(
    (input: string): boolean => {
      const result = parseFen(input);
      if (!result.ok) {
        setImportError(result.error);
        return false;
      }
      setImportError(null);
      commit({
        initialFen: result.data.initialFen,
        moves: [],
        ply: 0,
      });
      return true;
    },
    [commit],
  );

  const loadPgn = useCallback(
    (input: string): boolean => {
      const result = parsePgn(input);
      if (!result.ok) {
        setImportError(result.error);
        return false;
      }
      setImportError(null);
      commit({
        initialFen: result.data.initialFen,
        moves: result.data.moves,
        ply: result.data.moves.length,
      });
      return true;
    },
    [commit],
  );

  const reset = useCallback(() => {
    setImportError(null);
    commit({
      initialFen: STARTING_FEN,
      moves: [],
      ply: 0,
    });
  }, [commit]);

  const getPgn = useCallback((upToPly?: number) => {
    const current = gameRef.current;
    return exportPgn(current.initialFen, current.moves, upToPly);
  }, []);

  const clearError = useCallback(() => setImportError(null), []);

  const restoreState = useCallback(
    (next: { initialFen: string; moves: MoveEntry[]; ply: number }) => {
      const clamped = Math.max(0, Math.min(next.ply, next.moves.length));
      setImportError(null);
      commit({
        initialFen: next.initialFen,
        moves: next.moves,
        ply: clamped,
      });
    },
    [commit],
  );

  useEffect(() => {
    if (!enableKeyboard) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      const current = gameRef.current;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goToPly(current.ply - 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goToPly(current.ply + 1);
      } else if (e.key === "Home") {
        e.preventDefault();
        goToPly(0);
      } else if (e.key === "End") {
        e.preventDefault();
        goToPly(current.moves.length);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enableKeyboard, goToPly]);

  return {
    initialFen: game.initialFen,
    moves: game.moves,
    currentPly: game.ply,
    ...derived,
    importError,
    makeMove,
    playUci,
    goToPly,
    loadFen,
    loadPgn,
    reset,
    getPgn,
    clearError,
    truncateToPly,
    restoreState,
  };
}
