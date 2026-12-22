"use client";

import { useCallback, useMemo, useState } from "react";
import type { Color, Key } from "@lichess-org/chessground/types";
import { MoveHistory } from "@/components/analysis/MoveHistory";
import { ChessBoard } from "@/components/board/ChessBoard";
import { PlaySetup } from "@/components/play/PlaySetup";
import { useChessGame } from "@/hooks/useChessGame";
import { useStockfishPlayer } from "@/hooks/useStockfishPlayer";
import {
  DEFAULT_BOT_LEVEL,
  formatGameOutcome,
  getBotLevelConfig,
  getGameOutcome,
  resolvePlayerColor,
  type PlayerColorChoice,
} from "@/lib/chess/bot";

interface PlaySession {
  id: number;
  playerColor: Color;
  level: number;
}

export function PlayVsComputer() {
  const [colorChoice, setColorChoice] = useState<PlayerColorChoice>("white");
  const [level, setLevel] = useState<number>(DEFAULT_BOT_LEVEL);
  const [session, setSession] = useState<PlaySession | null>(null);
  const [orientation, setOrientation] = useState<Color>("white");
  const [resignedBy, setResignedBy] = useState<Color | null>(null);
  const [takebackCount, setTakebackCount] = useState(0);

  const {
    initialFen,
    moves,
    currentPly,
    currentFen,
    turnColor,
    checkColor,
    dests,
    lastMove,
    makeMove,
    playUci,
    goToPly,
    truncateToPly,
    reset,
  } = useChessGame();

  const outcome = useMemo(
    () => getGameOutcome(initialFen, moves, moves.length),
    [initialFen, moves],
  );

  const isViewingHistory = currentPly < moves.length;
  const isFinished = resignedBy !== null || outcome.status !== "playing";
  const isPlayerTurn = session !== null && turnColor === session.playerColor;
  const isBotTurn =
    session !== null &&
    !isFinished &&
    !isViewingHistory &&
    turnColor !== session.playerColor;
  const canPlayerMove =
    session !== null && !isFinished && !isViewingHistory && isPlayerTurn;

  const handleBotMove = useCallback(
    (uci: string) => {
      playUci(uci);
    },
    [playUci],
  );

  const requestKey = `${session?.id ?? 0}:${takebackCount}:${moves.length}`;
  const { error: engineError } = useStockfishPlayer({
    fen: currentFen,
    level: session?.level ?? level,
    enabled: isBotTurn,
    requestKey,
    onMove: handleBotMove,
  });

  const handlePlayerMove = useCallback(
    (from: Key, to: Key) => {
      if (!canPlayerMove) return false;
      return Boolean(makeMove(from, to));
    },
    [canPlayerMove, makeMove],
  );

  const startNewGame = () => {
    const resolvedColor = resolvePlayerColor(colorChoice);
    reset();
    setResignedBy(null);
    setTakebackCount(0);
    setOrientation(resolvedColor);
    setSession((prev) => ({
      id: (prev?.id ?? 0) + 1,
      playerColor: resolvedColor,
      level,
    }));
  };

  const handleChangeSetup = () => {
    reset();
    setResignedBy(null);
    setTakebackCount(0);
    setSession(null);
  };

  const handleFlip = () => {
    setOrientation((prev) => (prev === "white" ? "black" : "white"));
  };

  const minUndoPly = session?.playerColor === "black" ? 2 : 1;
  const canTakeback =
    session !== null && !isFinished && moves.length >= minUndoPly;

  const handleTakeback = () => {
    if (!session || !canTakeback) return;
    const playerMovedLast =
      session.playerColor === "white"
        ? moves.length % 2 === 1
        : moves.length % 2 === 0;
    const targetPly = moves.length - (playerMovedLast ? 1 : 2);
    setTakebackCount((count) => count + 1);
    truncateToPly(targetPly);
  };

  const handleResign = () => {
    if (!session || isFinished) return;
    setResignedBy(session.playerColor);
  };

  const botConfig = session ? getBotLevelConfig(session.level) : null;

  const statusText = (() => {
    if (!session) return "Choose your color and difficulty to start.";
    if (resignedBy) {
      const winner = resignedBy === "white" ? "Black" : "White";
      return `${resignedBy === "white" ? "White" : "Black"} resigned — ${winner} wins`;
    }
    if (outcome.status !== "playing") return formatGameOutcome(outcome);
    if (isViewingHistory) {
      return "Reviewing history — jump to latest move to continue.";
    }
    if (isBotTurn) return "Stockfish is thinking...";
    return "Your turn";
  })();

  return (
    <section className="mx-auto grid max-w-5xl items-start gap-4 p-4 md:grid-cols-[minmax(0,560px)_1fr]">
      <div className="self-start">
        <ChessBoard
          fen={currentFen}
          orientation={orientation}
          turnColor={turnColor}
          lastMove={lastMove}
          dests={dests}
          check={checkColor}
          movableColor={session ? session.playerColor : "both"}
          viewOnly={!canPlayerMove}
          onMove={handlePlayerMove}
        />
      </div>

      <aside className="flex min-w-0 flex-col gap-3 rounded border p-3 text-sm">
        <div className="flex items-center justify-between border-b pb-2">
          <strong className="text-sm">Play vs. Computer</strong>
          {botConfig && session && (
            <span className="text-xs tabular-nums opacity-70">
              Lvl {botConfig.level} ({botConfig.label}) ·{" "}
              {session.playerColor === "white" ? "White" : "Black"}
            </span>
          )}
        </div>

        <div className="rounded border bg-neutral-50 px-2.5 py-2 text-xs font-medium">
          {statusText}
        </div>

        {engineError && (
          <p
            role="alert"
            className="rounded border border-red-400/60 bg-red-50 px-2 py-1 text-xs text-red-700"
          >
            {engineError}
          </p>
        )}

        {!session ? (
          <PlaySetup
            colorChoice={colorChoice}
            level={level}
            onChangeColor={setColorChoice}
            onChangeLevel={setLevel}
            onStart={startNewGame}
          />
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleFlip}
                className="rounded border px-3 py-1 text-xs"
              >
                Flip
              </button>
              <button
                type="button"
                onClick={handleTakeback}
                disabled={!canTakeback}
                className="rounded border px-3 py-1 text-xs disabled:opacity-40"
              >
                Takeback
              </button>
              <button
                type="button"
                onClick={handleResign}
                disabled={isFinished}
                className="rounded border px-3 py-1 text-xs disabled:opacity-40"
              >
                Resign
              </button>
              {isViewingHistory && !isFinished && (
                <button
                  type="button"
                  onClick={() => goToPly(moves.length)}
                  className="rounded border border-neutral-900 bg-neutral-900 px-3 py-1 text-xs text-white"
                >
                  Back to live
                </button>
              )}
            </div>

            <MoveHistory
              initialFen={initialFen}
              moves={moves}
              currentPly={currentPly}
              onSelectPly={goToPly}
            />

            <div className="flex gap-2 border-t pt-2">
              <button
                type="button"
                onClick={startNewGame}
                className="flex-1 rounded border border-neutral-900 bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white"
              >
                Rematch
              </button>
              <button
                type="button"
                onClick={handleChangeSetup}
                className="flex-1 rounded border px-3 py-1.5 text-xs"
              >
                New Setup
              </button>
            </div>
          </>
        )}
      </aside>
    </section>
  );
}
