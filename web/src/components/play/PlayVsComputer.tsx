"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Flag,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Undo2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import type { Color, Key } from "@lichess-org/chessground/types";
import { MoveHistory } from "@/components/analysis/MoveHistory";
import { ChessBoard } from "@/components/board/ChessBoard";
import { PlaySetup } from "@/components/play/PlaySetup";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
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
import { cn } from "@/lib/utils";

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

  const statusTone = (() => {
    if (!session || isFinished) {
      return "border-border bg-surface-elevated text-foreground";
    }
    if (isViewingHistory) {
      return "border-warning/30 bg-warning-subtle text-warning";
    }
    if (isBotTurn) {
      return "border-border bg-surface-elevated text-foreground-muted";
    }
    return "border-accent/35 bg-accent/10 text-foreground";
  })();

  return (
    <section className="mx-auto grid w-full max-w-6xl items-start gap-5 px-4 py-4 md:grid-cols-[minmax(0,min(580px,calc(100dvh-9.5rem)))_minmax(320px,1fr)]">
      <div className="mx-auto w-full max-w-[min(100%,calc(100dvh-10rem))] self-start md:mx-0 md:max-w-none">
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
            className="relative aspect-square w-full self-start rounded-md border border-border bg-surface-elevated"
            aria-hidden="true"
          />
        )}
      </div>

      <aside className="flex min-w-0 flex-col gap-3">
        <Card>
          <CardHeader>
            <strong className="text-sm font-semibold text-foreground">
              {t("title")}
            </strong>
            {botConfig && session && (
              <Badge>
                {t("botBadge", {
                  level: botConfig.level,
                  tier: t(`tiers.${botConfig.tier}`),
                  color: t(`colors.${session.playerColor}`),
                })}
              </Badge>
            )}
          </CardHeader>

          <CardContent className="flex flex-col gap-3.5">
            <div
              className={cn(
                "rounded-md border px-3 py-2 text-xs leading-normal font-medium",
                statusTone,
              )}
            >
              {statusText}
            </div>

            {engineError && (
              <p
                role="alert"
                className="rounded-md border border-danger/30 bg-danger-subtle px-2.5 py-1.5 text-xs leading-normal text-danger"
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
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="compact" onClick={handleFlip}>
                  <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("flip")}
                </Button>
                <Button
                  variant="secondary"
                  size="compact"
                  onClick={handleTakeback}
                  disabled={!canTakeback}
                >
                  <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("takeback")}
                </Button>
                <Button
                  variant="danger"
                  size="compact"
                  onClick={handleResign}
                  disabled={isFinished}
                >
                  <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("resign")}
                </Button>
                {isViewingHistory && !isFinished && (
                  <Button
                    variant="primary"
                    size="compact"
                    onClick={() => goToPly(moves.length)}
                  >
                    <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("backToLive")}
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {session && (
          <>
            <MoveHistory
              initialFen={initialFen}
              moves={moves}
              currentPly={currentPly}
              onSelectPly={goToPly}
            />

            <Card>
              <CardContent className="flex flex-wrap gap-2 p-3">
                <Button
                  variant="primary"
                  onClick={startNewGame}
                  className="flex-1"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("rematch")}
                </Button>
                <Button
                  variant="secondary"
                  onClick={handleChangeSetup}
                  className="flex-1"
                >
                  <SlidersHorizontal
                    className="h-3.5 w-3.5"
                    aria-hidden="true"
                  />
                  {t("newSetup")}
                </Button>
              </CardContent>
            </Card>
          </>
        )}
      </aside>
    </section>
  );
}
