"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { Color, Key } from "@lichess-org/chessground/types";
import { MoveHistory } from "@/components/analysis/MoveHistory";
import { ChessBoard } from "@/components/board/ChessBoard";
import { PlaySetup } from "@/components/play/PlaySetup";
import { useChessGame } from "@/hooks/useChessGame";
import { useStockfishPlayer } from "@/hooks/useStockfishPlayer";
import {
  DEFAULT_BOT_LEVEL,
  clampSkillLevel,
  getBotLevelConfig,
  getGameOutcome,
  resolvePlayerColor,
  type GameOutcome,
  type PlayerColorChoice,
} from "@/lib/chess/bot";
import { STARTING_FEN, parsePgn, type MoveEntry } from "@/lib/chess/pgn";

const PLAY_STORAGE_KEY = "chessnet:play:v1";

interface SavedPlayState {
  started: boolean;
  pgn: string;
  currentPly: number;
  playerColor: Color;
  level: number;
  orientation: Color;
  resignedBy: Color | null;
  colorChoice: PlayerColorChoice;
}

function isColor(value: unknown): value is Color {
  return value === "white" || value === "black";
}

function isColorChoice(value: unknown): value is PlayerColorChoice {
  return value === "white" || value === "black" || value === "random";
}

function readPlayState(): SavedPlayState | null {
  try {
    const raw = window.sessionStorage.getItem(PLAY_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const data = parsed as Record<string, unknown>;
    if (data.started !== true) return null;

    const playerColor: Color = isColor(data.playerColor)
      ? data.playerColor
      : "white";
    const orientation: Color = isColor(data.orientation)
      ? data.orientation
      : playerColor;
    const level = clampSkillLevel(
      typeof data.level === "number" ? data.level : DEFAULT_BOT_LEVEL,
    );
    const pgn = typeof data.pgn === "string" ? data.pgn : "";
    const currentPly =
      typeof data.currentPly === "number" && Number.isFinite(data.currentPly)
        ? Math.floor(data.currentPly)
        : 0;
    const resignedBy: Color | null = isColor(data.resignedBy)
      ? data.resignedBy
      : null;
    const colorChoice: PlayerColorChoice = isColorChoice(data.colorChoice)
      ? data.colorChoice
      : playerColor;

    return {
      started: true,
      pgn,
      currentPly,
      playerColor,
      level,
      orientation,
      resignedBy,
      colorChoice,
    };
  } catch {
    return null;
  }
}

function writePlayState(state: SavedPlayState): void {
  try {
    window.sessionStorage.setItem(PLAY_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or access errors.
  }
}

function clearPlayState(): void {
  try {
    window.sessionStorage.removeItem(PLAY_STORAGE_KEY);
  } catch {
    // Ignore storage access errors.
  }
}

interface PlaySession {
  id: number;
  playerColor: Color;
  level: number;
}

function getOutcomeText(
  outcome: GameOutcome,
  t: ReturnType<typeof useTranslations<"Play">>,
): string {
  switch (outcome.status) {
    case "playing":
      return "";
    case "checkmate":
      return outcome.winner === "white"
        ? t("status.checkmateWhite")
        : t("status.checkmateBlack");
    case "stalemate":
      return t("status.stalemate");
    case "threefold":
      return t("status.threefold");
    case "fifty-move":
      return t("status.fiftyMove");
    case "insufficient":
      return t("status.insufficient");
    case "draw":
      return t("status.draw");
  }
}

export function PlayVsComputer() {
  const t = useTranslations("Play");
  const [colorChoice, setColorChoice] = useState<PlayerColorChoice>("white");
  const [level, setLevel] = useState<number>(DEFAULT_BOT_LEVEL);
  const [session, setSession] = useState<PlaySession | null>(null);
  const [orientation, setOrientation] = useState<Color>("white");
  const [resignedBy, setResignedBy] = useState<Color | null>(null);
  const [takebackCount, setTakebackCount] = useState(0);
  const [isRestored, setIsRestored] = useState(false);
  const hasRestoredRef = useRef(false);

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
    getPgn,
    restoreState,
  } = useChessGame();

  useEffect(() => {
    if (!hasRestoredRef.current) return;

    if (!session) {
      clearPlayState();
      return;
    }

    writePlayState({
      started: true,
      pgn: getPgn(),
      currentPly,
      playerColor: session.playerColor,
      level: session.level,
      orientation,
      resignedBy,
      colorChoice,
    });
  }, [session, moves, currentPly, orientation, resignedBy, colorChoice, getPgn]);

  useEffect(() => {
    let cancelled = false;

    queueMicrotask(() => {
      if (cancelled) return;

      const saved = readPlayState();
      if (saved) {
        let nextInitialFen = STARTING_FEN;
        let nextMoves: MoveEntry[] = [];

        if (saved.pgn.trim()) {
          const parsedPgn = parsePgn(saved.pgn);
          if (parsedPgn.ok) {
            nextInitialFen = parsedPgn.data.initialFen;
            nextMoves = parsedPgn.data.moves;
          }
        }

        restoreState({
          initialFen: nextInitialFen,
          moves: nextMoves,
          ply: saved.pgn.trim() ? saved.currentPly : 0,
        });
        setColorChoice(saved.colorChoice);
        setLevel(saved.level);
        setOrientation(saved.orientation);
        setResignedBy(saved.resignedBy);
        setTakebackCount(0);
        setSession({
          id: 1,
          playerColor: saved.playerColor,
          level: saved.level,
        });
      }

      hasRestoredRef.current = true;
      setIsRestored(true);
    });

    return () => {
      cancelled = true;
      hasRestoredRef.current = false;
    };
  }, [restoreState]);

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
    clearPlayState();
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
    clearPlayState();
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
    if (!session) return t("status.chooseSetup");
    if (resignedBy) {
      return resignedBy === "white"
        ? t("status.resignedWhite")
        : t("status.resignedBlack");
    }
    if (outcome.status !== "playing") return getOutcomeText(outcome, t);
    if (isViewingHistory) {
      return t("status.reviewingHistory");
    }
    if (isBotTurn) return t("status.botThinking");
    return t("status.yourTurn");
  })();

  return (
    <section className="mx-auto grid max-w-5xl items-start gap-4 p-4 md:grid-cols-[minmax(0,560px)_1fr]">
      <div className="self-start">
        {isRestored ? (
          <ChessBoard
            key={session?.id ?? 0}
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
        ) : (
          <div
            className="relative aspect-square w-full self-start rounded bg-surface"
            aria-hidden="true"
          />
        )}
      </div>

      <aside className="flex min-w-0 flex-col gap-3 rounded border p-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b pb-2">
          <strong className="text-sm">{t("title")}</strong>
          {botConfig && session && (
            <span className="text-xs tabular-nums opacity-70">
              {t("botBadge", {
                level: botConfig.level,
                tier: t(`tiers.${botConfig.tier}`),
                color: t(`colors.${session.playerColor}`),
              })}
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
            {t(`errors.${engineError}`)}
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
                {t("flip")}
              </button>
              <button
                type="button"
                onClick={handleTakeback}
                disabled={!canTakeback}
                className="rounded border px-3 py-1 text-xs disabled:opacity-40"
              >
                {t("takeback")}
              </button>
              <button
                type="button"
                onClick={handleResign}
                disabled={isFinished}
                className="rounded border px-3 py-1 text-xs disabled:opacity-40"
              >
                {t("resign")}
              </button>
              {isViewingHistory && !isFinished && (
                <button
                  type="button"
                  onClick={() => goToPly(moves.length)}
                  className="rounded border border-neutral-900 bg-neutral-900 px-3 py-1 text-xs text-white"
                >
                  {t("backToLive")}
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
                {t("rematch")}
              </button>
              <button
                type="button"
                onClick={handleChangeSetup}
                className="flex-1 rounded border px-3 py-1.5 text-xs"
              >
                {t("newSetup")}
              </button>
            </div>
          </>
        )}
      </aside>
    </section>
  );
}
