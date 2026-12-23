"use client";

import { useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";

export const ANALYSIS_MAX_DEPTH = 30;
const THROTTLE_MS = 120;
const STOP_TIMEOUT_MS = 1500;
const MAX_DISPLAY_PV_MOVES = 10;

export type AnalysisStatus = "off" | "initializing" | "searching" | "done";

export interface AnalysisLine {
  multipv: number;
  depth: number;
  cp?: number;
  mate?: number;
  bestMove?: string;
  pvUci: string[];
  pvSan: string[];
}

export interface StockfishAnalysis {
  status: AnalysisStatus;
  depth: number;
  cp?: number;
  mate?: number;
  bestMove?: string;
  lines: AnalysisLine[];
  maxDepth: number;
}

const OFF_ANALYSIS: StockfishAnalysis = {
  status: "off",
  depth: 0,
  lines: [],
  maxDepth: ANALYSIS_MAX_DEPTH,
};

interface PendingSearch {
  fen: string;
  multiPv: 1 | 3;
  gen: number;
}

interface Snapshot {
  key: string;
  analysis: StockfishAnalysis;
}

interface RawLine {
  multipv: number;
  depth: number;
  cp?: number;
  mate?: number;
  pvUci: string[];
}

function normalizeScore(score: number, turnSign: 1 | -1): number {
  const value = score * turnSign;
  return value === 0 ? 0 : value;
}

function uciPvToSan(fen: string, pvUci: string[]): string[] {
  const result: string[] = [];
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return pvUci.slice(0, MAX_DISPLAY_PV_MOVES);
  }

  for (const uci of pvUci.slice(0, MAX_DISPLAY_PV_MOVES)) {
    if (uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    try {
      const move = chess.move({ from, to, promotion });
      if (!move) break;
      result.push(move.san);
    } catch {
      break;
    }
  }

  return result;
}

function getTerminalState(
  fen: string,
): { cp?: number; mate?: number } | null {
  try {
    const chess = new Chess(fen);
    if (chess.isCheckmate()) {
      return { mate: 0 };
    }
    if (chess.isStalemate() || chess.moves().length === 0) {
      return { cp: 0 };
    }
    return null;
  } catch {
    return { cp: 0 };
  }
}

export interface UseStockfishOptions {
  enabled?: boolean;
  multiPv?: 1 | 3;
}

interface WorkerController {
  worker: Worker | null;
  ready: boolean;
  isSearching: boolean;
  stopSent: boolean;
  stopTimer: ReturnType<typeof setTimeout> | null;
  throttleTimer: ReturnType<typeof setTimeout> | null;
  appliedMultiPv: number | null;
  generation: number;
  activeGen: number;
  activeFen: string;
  activeKey: string;
  activeMultiPv: 1 | 3;
  turnSign: 1 | -1;
  pending: PendingSearch | null;
  rawLines: Map<number, RawLine>;
  sanCache: Map<string, string[]>;
  dirty: boolean;
  disposed: boolean;
  enabled: boolean;
  isHidden: boolean;
}

function makeKey(fen: string, multiPv: 1 | 3): string {
  return `${fen}|${multiPv}`;
}

export function useStockfish(
  fen: string | null,
  options: UseStockfishOptions = {},
): StockfishAnalysis {
  const { enabled = true, multiPv = 1 } = options;
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const ctrlRef = useRef<WorkerController | null>(null);
  const desiredRef = useRef<{ fen: string | null; multiPv: 1 | 3; enabled: boolean }>({
    fen,
    multiPv,
    enabled,
  });

  useEffect(() => {
    desiredRef.current = { fen, multiPv, enabled };
  }, [fen, multiPv, enabled]);

  useEffect(() => {
    const ctrl: WorkerController = {
      worker: null,
      ready: false,
      isSearching: false,
      stopSent: false,
      stopTimer: null,
      throttleTimer: null,
      appliedMultiPv: null,
      generation: 0,
      activeGen: -1,
      activeFen: "",
      activeKey: "",
      activeMultiPv: 1,
      turnSign: 1,
      pending: null,
      rawLines: new Map(),
      sanCache: new Map(),
      dirty: false,
      disposed: false,
      enabled: desiredRef.current.enabled,
      isHidden: document.visibilityState === "hidden",
    };
    ctrlRef.current = ctrl;

    const clearStopTimer = () => {
      if (ctrl.stopTimer !== null) {
        clearTimeout(ctrl.stopTimer);
        ctrl.stopTimer = null;
      }
    };

    const clearThrottleTimer = () => {
      if (ctrl.throttleTimer !== null) {
        clearTimeout(ctrl.throttleTimer);
        ctrl.throttleTimer = null;
      }
    };

    const buildAnalysis = (status: AnalysisStatus): StockfishAnalysis => {
      const sorted = Array.from(ctrl.rawLines.values()).sort(
        (a, b) => a.multipv - b.multipv,
      );
      const lines: AnalysisLine[] = sorted.map((raw) => {
        const pvSignature = raw.pvUci.slice(0, MAX_DISPLAY_PV_MOVES).join(" ");
        let pvSan = ctrl.sanCache.get(pvSignature);
        if (!pvSan) {
          pvSan = uciPvToSan(ctrl.activeFen, raw.pvUci);
          ctrl.sanCache.set(pvSignature, pvSan);
        }
        return {
          multipv: raw.multipv,
          depth: raw.depth,
          cp: raw.cp,
          mate: raw.mate,
          bestMove: raw.pvUci[0],
          pvUci: raw.pvUci.slice(0, MAX_DISPLAY_PV_MOVES),
          pvSan,
        };
      });

      const primary = lines[0];
      return {
        status,
        depth: primary?.depth ?? 0,
        cp: primary?.cp,
        mate: primary?.mate,
        bestMove: primary?.bestMove,
        lines,
        maxDepth: ANALYSIS_MAX_DEPTH,
      };
    };

    const flush = (status: AnalysisStatus) => {
      clearThrottleTimer();
      ctrl.dirty = false;
      if (ctrl.disposed || ctrl.activeGen !== ctrl.generation || !ctrl.activeKey) {
        return;
      }
      setSnapshot({
        key: ctrl.activeKey,
        analysis: buildAnalysis(status),
      });
    };

    const scheduleFlush = () => {
      ctrl.dirty = true;
      if (ctrl.throttleTimer !== null) return;
      ctrl.throttleTimer = setTimeout(() => {
        ctrl.throttleTimer = null;
        if (!ctrl.dirty) return;
        flush("searching");
      }, THROTTLE_MS);
    };

    const send = (cmd: string) => {
      ctrl.worker?.postMessage(cmd);
    };

    const terminateWorker = () => {
      clearStopTimer();
      clearThrottleTimer();
      if (ctrl.worker) {
        ctrl.worker.onmessage = null;
        try {
          ctrl.worker.postMessage("stop");
        } catch {
          // Worker may already be terminating.
        }
        ctrl.worker.terminate();
        ctrl.worker = null;
      }
      ctrl.ready = false;
      ctrl.isSearching = false;
      ctrl.stopSent = false;
      ctrl.appliedMultiPv = null;
      ctrl.activeGen = -1;
    };

    const startSearch = (req: PendingSearch) => {
      if (ctrl.disposed || !ctrl.worker || !ctrl.ready) return;
      if (req.gen !== ctrl.generation) return;

      if (req.multiPv !== ctrl.appliedMultiPv) {
        ctrl.appliedMultiPv = req.multiPv;
        ctrl.ready = false;
        ctrl.pending = req;
        send(`setoption name MultiPV value ${req.multiPv}`);
        send("isready");
        return;
      }

      ctrl.activeGen = req.gen;
      ctrl.activeFen = req.fen;
      ctrl.activeKey = makeKey(req.fen, req.multiPv);
      ctrl.activeMultiPv = req.multiPv;
      ctrl.turnSign = req.fen.split(/\s+/)[1] === "b" ? -1 : 1;
      ctrl.rawLines.clear();
      ctrl.sanCache.clear();
      ctrl.dirty = false;
      ctrl.isSearching = true;
      ctrl.stopSent = false;

      send(`position fen ${req.fen}`);
      send("go infinite");
    };

    const requestStop = () => {
      if (!ctrl.worker || !ctrl.isSearching || ctrl.stopSent) return;
      ctrl.stopSent = true;
      send("stop");
      clearStopTimer();
      ctrl.stopTimer = setTimeout(() => {
        ctrl.stopTimer = null;
        if (ctrl.disposed) return;
        // Watchdog: worker failed to reply with bestmove in time.
        const nextPending = ctrl.pending;
        terminateWorker();
        if (nextPending && nextPending.gen === ctrl.generation && ctrl.enabled && !ctrl.isHidden) {
          ensureWorker();
          ctrl.pending = nextPending;
        }
      }, STOP_TIMEOUT_MS);
    };

    const handleLine = (rawLine: string) => {
      if (ctrl.disposed) return;
      const line = rawLine.trim();
      if (!line) return;

      if (line === "readyok") {
        ctrl.ready = true;
        if (ctrl.pending && ctrl.pending.gen === ctrl.generation) {
          const next = ctrl.pending;
          ctrl.pending = null;
          startSearch(next);
        }
        return;
      }

      if (line.startsWith("bestmove ")) {
        clearStopTimer();
        ctrl.isSearching = false;
        const wasCurrentGen = ctrl.activeGen === ctrl.generation;
        const wasStopped = ctrl.stopSent;
        ctrl.stopSent = false;

        if (wasCurrentGen && !ctrl.pending && ctrl.rawLines.size > 0) {
          flush("done");
        } else if (wasCurrentGen && !wasStopped && !ctrl.pending) {
          const moveToken = line.split(/\s+/)[1];
          if (moveToken === "(none)") {
            flush("done");
          }
        }

        if (ctrl.pending) {
          const next = ctrl.pending;
          ctrl.pending = null;
          if (next.gen === ctrl.generation && ctrl.enabled && !ctrl.isHidden) {
            startSearch(next);
          }
        }
        return;
      }

      if (ctrl.activeGen !== ctrl.generation || ctrl.stopSent) return;
      if (!line.startsWith("info ")) return;
      if (/\b(lowerbound|upperbound)\b/.test(line)) return;

      const pvIndex = line.indexOf(" pv ");
      if (pvIndex === -1) return;

      const depthMatch = line.match(/\bdepth (\d+)/);
      if (!depthMatch) return;
      const depth = Number(depthMatch[1]);

      const cpMatch = line.match(/\bscore cp (-?\d+)/);
      const mateMatch = line.match(/\bscore mate (-?\d+)/);
      if (!cpMatch && !mateMatch) return;

      const mpvMatch = line.match(/\bmultipv (\d+)/);
      const multipv = mpvMatch ? Number(mpvMatch[1]) : 1;
      if (multipv > ctrl.activeMultiPv) return;

      const pvUci = line
        .slice(pvIndex + 4)
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (pvUci.length === 0) return;

      const nextLine: RawLine = { multipv, depth, pvUci };
      if (cpMatch) {
        nextLine.cp = normalizeScore(Number(cpMatch[1]), ctrl.turnSign);
      } else if (mateMatch) {
        nextLine.mate = normalizeScore(Number(mateMatch[1]), ctrl.turnSign);
      }

      ctrl.rawLines.set(multipv, nextLine);
      scheduleFlush();

      if (
        depth > ANALYSIS_MAX_DEPTH ||
        (depth >= ANALYSIS_MAX_DEPTH && multipv >= ctrl.activeMultiPv)
      ) {
        flush("done");
        ctrl.pending = null;
        requestStop();
      }
    };

    const ensureWorker = () => {
      if (ctrl.worker || ctrl.disposed) return;
      const worker = new Worker("/stockfish/stockfish-19-lite-single.js");
      worker.onmessage = (event: MessageEvent<string>) => {
        handleLine(String(event.data));
      };
      ctrl.worker = worker;
      ctrl.ready = false;
      ctrl.isSearching = false;
      ctrl.stopSent = false;
      ctrl.appliedMultiPv = null;
      send("uci");
      send("isready");
    };

    const syncDesired = () => {
      if (ctrl.disposed) return;
      const desired = desiredRef.current;
      ctrl.enabled = desired.enabled;
      ctrl.generation += 1;
      const gen = ctrl.generation;
      clearThrottleTimer();
      ctrl.dirty = false;
      ctrl.activeGen = -1;
      ctrl.pending = null;

      if (!desired.enabled || !desired.fen || ctrl.isHidden) {
        requestStop();
        return;
      }

      const terminal = getTerminalState(desired.fen);
      if (terminal) {
        requestStop();
        const key = makeKey(desired.fen, desired.multiPv);
        queueMicrotask(() => {
          if (ctrl.disposed || ctrl.generation !== gen) return;
          setSnapshot({
            key,
            analysis: {
              status: "done",
              depth: 0,
              cp: terminal.cp,
              mate: terminal.mate,
              lines: [],
              maxDepth: ANALYSIS_MAX_DEPTH,
            },
          });
        });
        return;
      }

      ensureWorker();

      const req: PendingSearch = {
        fen: desired.fen,
        multiPv: desired.multiPv,
        gen,
      };

      if (!ctrl.ready) {
        ctrl.pending = req;
        return;
      }

      if (ctrl.isSearching) {
        ctrl.pending = req;
        requestStop();
        return;
      }

      startSearch(req);
    };

    // Expose sync function on controller for the reactive effect below.
    (ctrl as WorkerController & { sync?: () => void }).sync = syncDesired;

    const handleVisibilityChange = () => {
      ctrl.isHidden = document.visibilityState === "hidden";
      syncDesired();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    syncDesired();

    return () => {
      ctrl.disposed = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      terminateWorker();
      ctrlRef.current = null;
    };
  }, []);

  // Re-sync whenever fen, multiPv, or enabled changes (deduped for Strict Mode).
  const lastSyncedRef = useRef<string | null>(null);
  useEffect(() => {
    const sig = `${enabled ? 1 : 0}|${multiPv}|${fen ?? ""}`;
    if (lastSyncedRef.current === null) {
      lastSyncedRef.current = sig;
      return;
    }
    if (lastSyncedRef.current === sig) return;
    lastSyncedRef.current = sig;
    const ctrl = ctrlRef.current as
      | (WorkerController & { sync?: () => void })
      | null;
    ctrl?.sync?.();
  }, [fen, multiPv, enabled]);

  if (!enabled || !fen) {
    return OFF_ANALYSIS;
  }

  const key = makeKey(fen, multiPv);
  if (snapshot?.key !== key) {
    return {
      status: "initializing",
      depth: 0,
      lines: [],
      maxDepth: ANALYSIS_MAX_DEPTH,
    };
  }

  return snapshot.analysis;
}
