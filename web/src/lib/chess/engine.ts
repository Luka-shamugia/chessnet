export interface EngineEval {
  depth: number;
  cp?: number;
  mate?: number;
  bestMove?: string;
}

export interface SearchOptions {
  depth?: number;
  movetimeMs?: number;
  skillLevel?: number; // 0-20
}

type EvalListener = (info: EngineEval) => void;
type BestMoveListener = (bestMove: string | undefined) => void;

interface SearchRequest {
  fen: string;
  depth?: number;
  movetimeMs?: number;
  skillLevel?: number;
  onBestMove?: BestMoveListener;
}

const DEFAULT_DEPTH = 14;

export class StockfishEngine {
  private worker: Worker | null = null;
  private onEval?: EvalListener;
  private latest: EngineEval = { depth: 0 };
  private turnSign: 1 | -1 = 1; // 1 = White to move, -1 = Black to move

  private ready = false;
  private isSearching = false;
  private stopSent = false;
  private appliedSkillLevel: number | null = null;
  private activeRequest: SearchRequest | null = null;
  private pending: SearchRequest | null = null;

  init(onEval?: EvalListener): void {
    if (this.worker) this.destroy();

    this.onEval = onEval;
    this.worker = new Worker("/stockfish/stockfish-19-lite-single.js");
    this.worker.onmessage = (event: MessageEvent<string>) => {
      this.handleLine(String(event.data));
    };

    this.send("uci");
    this.send("isready");
  }

  evaluate(fen: string, depth = DEFAULT_DEPTH): void {
    this.enqueue({ fen, depth });
  }

  requestMove(
    fen: string,
    options: SearchOptions,
    onBestMove: BestMoveListener,
  ): void {
    this.enqueue({
      fen,
      depth: options.depth,
      movetimeMs: options.movetimeMs,
      skillLevel: options.skillLevel,
      onBestMove,
    });
  }

  cancel(): void {
    this.pending = null;
    this.activeRequest = null;

    if (this.isSearching && !this.stopSent) {
      this.stopSent = true;
      this.send("stop");
    }
  }

  destroy(): void {
    if (this.worker) {
      this.worker.onmessage = null;
      this.send("stop");
      this.worker.terminate();
      this.worker = null;
    }

    this.onEval = undefined;
    this.ready = false;
    this.isSearching = false;
    this.stopSent = false;
    this.appliedSkillLevel = null;
    this.activeRequest = null;
    this.pending = null;
  }

  private enqueue(request: SearchRequest): void {
    if (!this.worker) return;

    if (!this.ready) {
      this.pending = request;
      return;
    }

    if (this.isSearching) {
      this.pending = request;
      if (!this.stopSent) {
        this.stopSent = true;
        this.send("stop");
      }
      return;
    }

    this.applySkillAndStart(request);
  }

  private applySkillAndStart(request: SearchRequest): void {
    if (request.skillLevel !== undefined) {
      const skillLevel = Math.max(
        0,
        Math.min(20, Math.round(request.skillLevel)),
      );
      if (skillLevel !== this.appliedSkillLevel) {
        this.appliedSkillLevel = skillLevel;
        this.ready = false;
        this.pending = request;
        this.send(`setoption name Skill Level value ${skillLevel}`);
        this.send("isready");
        return;
      }
    }

    this.startSearch(request);
  }

  private send(command: string): void {
    this.worker?.postMessage(command);
  }

  private startSearch(request: SearchRequest): void {
    this.activeRequest = request;
    this.isSearching = true;
    this.stopSent = false;
    this.turnSign = request.fen.split(" ")[1] === "b" ? -1 : 1;
    this.latest = { depth: 0 };

    const limits: string[] = [];
    if (request.depth !== undefined) limits.push(`depth ${request.depth}`);
    if (request.movetimeMs !== undefined) {
      limits.push(`movetime ${request.movetimeMs}`);
    }

    this.send(`position fen ${request.fen}`);
    this.send(
      `go ${limits.length > 0 ? limits.join(" ") : `depth ${DEFAULT_DEPTH}`}`,
    );
  }

  private normalize(score: number): number {
    const value = score * this.turnSign;
    return value === 0 ? 0 : value; // Avoid "-0"
  }

  private handleLine(line: string): void {
    const trimmed = line.trim();
    if (!trimmed) return;

    if (trimmed === "readyok") {
      this.ready = true;
      if (this.pending) {
        const next = this.pending;
        this.pending = null;
        this.applySkillAndStart(next);
      }
      return;
    }

    if (trimmed.startsWith("bestmove ")) {
      this.isSearching = false;
      const wasStale = this.stopSent;
      this.stopSent = false;
      const completed = this.activeRequest;
      this.activeRequest = null;

      if (this.pending) {
        const next = this.pending;
        this.pending = null;
        this.applySkillAndStart(next);
        return;
      }

      if (!wasStale && completed) {
        const moveToken = trimmed.split(/\s+/)[1];
        const bestMove =
          moveToken && moveToken !== "(none)" ? moveToken : undefined;
        this.latest.bestMove = bestMove;

        if (completed.onBestMove) {
          completed.onBestMove(bestMove);
        } else {
          this.onEval?.({ ...this.latest });
        }
      }
      return;
    }

    if (!this.onEval || this.stopSent || !trimmed.startsWith("info ")) return;
    if (/\b(lowerbound|upperbound)\b/.test(trimmed)) return;

    let updated = false;
    const depthMatch = trimmed.match(/\bdepth (\d+)/);
    const cpMatch = trimmed.match(/\bscore cp (-?\d+)/);
    const mateMatch = trimmed.match(/\bscore mate (-?\d+)/);

    if (depthMatch) {
      const depth = Number(depthMatch[1]);
      if (depth !== this.latest.depth) {
        this.latest.depth = depth;
        updated = true;
      }
    }

    if (cpMatch) {
      const cp = this.normalize(Number(cpMatch[1]));
      if (cp !== this.latest.cp || this.latest.mate !== undefined) {
        this.latest.cp = cp;
        delete this.latest.mate;
        updated = true;
      }
    } else if (mateMatch) {
      const mate = this.normalize(Number(mateMatch[1]));
      if (mate !== this.latest.mate || this.latest.cp !== undefined) {
        this.latest.mate = mate;
        delete this.latest.cp;
        updated = true;
      }
    }

    const hasScore =
      this.latest.cp !== undefined || this.latest.mate !== undefined;
    if (updated && hasScore) {
      this.onEval({ ...this.latest });
    }
  }
}
