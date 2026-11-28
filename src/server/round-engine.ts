/**
 * Round engine — shared by duel and party modes.
 *
 * A round consists of one or more boards. Each board is a word that gets
 * drawn stage by stage (LLM splits the word into parts → image model draws the
 * first part → image-edit model adds each following part). All boards reveal
 * their stages in sync on a timer; guessers race to name the word.
 *
 *   duel : 2 boards, each player guesses the opponent's word, first correct wins
 *   party: 1 AI board, everyone guesses, earlier correct guesses score more
 */
import { nanoid } from "nanoid";
import type { BoardPublic, DrawingStage, GameMode, GuessResult, JokerType, RoundPhase } from "../shared/types";
import * as falApi from "./fal";

export const REVEAL_INTERVAL_MS = Number(process.env.REVEAL_INTERVAL_MS ?? 8000);
export const STAGES_PER_WORD = Number(process.env.STAGES_PER_WORD ?? 5);

export interface BoardSpec {
  ownerId: string | "ai";
  word: string;
  guesserIds: string[];
}

interface Board {
  id: string;
  ownerId: string | "ai";
  word: string;
  guesserIds: string[];
  parts: string[];
  stages: DrawingStage[];
  revealedCount: number;
  solvedBy: string[]; // party mode: several players can solve
  videoUrl?: string;
  audioUrl?: string;
}

export interface RoundCallbacks {
  onChange: () => void;
  onLog: (line: string) => void;
  onScore: (playerId: string, points: number) => void;
}

export function normalizeGuess(s: string): string {
  return s
    .toLocaleLowerCase("tr")
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

export class RoundEngine {
  phase: RoundPhase = "generating";
  nextRevealAt: number | null = null;
  winnerIds: string[] = [];

  private boards: Board[] = [];
  private timer: NodeJS.Timeout | null = null;
  private doubleGuessArmed = new Set<string>(); // playerId
  private usedJokers = new Map<string, Set<JokerType>>();
  private disposed = false;

  constructor(
    private readonly mode: GameMode,
    specs: BoardSpec[],
    private readonly cb: RoundCallbacks,
  ) {
    this.boards = specs.map((s) => ({
      id: nanoid(8),
      ownerId: s.ownerId,
      word: s.word,
      guesserIds: s.guesserIds,
      parts: [],
      stages: [],
      revealedCount: 0,
      solvedBy: [],
    }));
  }

  /** Kick off generation for every board and start the reveal loop. */
  async start(): Promise<void> {
    this.phase = "generating";
    this.cb.onChange();
    // Generate boards in parallel; each board's stages are sequential.
    const jobs = this.boards.map((b) => this.generateBoard(b));
    // Begin revealing as soon as stage 1 of every board is ready.
    await this.waitUntil(() => this.boards.every((b) => b.stages[0]?.imageUrl));
    if (this.disposed) return;
    this.phase = "revealing";
    this.revealNext();
    void Promise.allSettled(jobs);
  }

  private async generateBoard(b: Board): Promise<void> {
    try {
      b.parts = await falApi.splitIntoParts(b.word, STAGES_PER_WORD);
      b.stages = b.parts.map((partLabel, index) => ({ index, partLabel, imageUrl: null }));
      this.cb.onChange();
      let prev: string | null = null;
      for (const stage of b.stages) {
        if (this.disposed) return;
        stage.imageUrl = prev
          ? await falApi.addPart(prev, stage.partLabel, stage.index + 1)
          : await falApi.drawFirstStage(stage.partLabel);
        prev = stage.imageUrl;
        this.cb.onChange();
      }
    } catch (err) {
      this.cb.onLog(`Çizim hatası: ${(err as Error).message}`);
    }
  }

  /** Reveal the next stage on all boards, in sync. Waits if a stage isn't generated yet. */
  private revealNext(): void {
    if (this.disposed || this.phase !== "revealing") return;
    const canReveal = this.boards.every(
      (b) => b.revealedCount < b.stages.length && b.stages[b.revealedCount]?.imageUrl,
    );
    const allDone = this.boards.every((b) => b.stages.length > 0 && b.revealedCount >= b.stages.length);

    if (allDone) {
      // Give one last interval to guess the final drawing, then end.
      this.schedule(() => this.finish());
      return;
    }
    if (canReveal) {
      for (const b of this.boards) b.revealedCount++;
      this.cb.onChange();
    }
    this.schedule(() => this.revealNext(), canReveal ? REVEAL_INTERVAL_MS : 500);
  }

  private schedule(fn: () => void, ms = REVEAL_INTERVAL_MS): void {
    if (this.timer) clearTimeout(this.timer);
    this.nextRevealAt = Date.now() + ms;
    this.timer = setTimeout(fn, ms);
  }

  guess(playerId: string, boardId: string, raw: string): GuessResult {
    const guess = raw.slice(0, 64);
    const board = this.boards.find((b) => b.id === boardId);
    const base = { boardId, guess };
    if (!board || this.phase !== "revealing") return { ...base, correct: false };
    if (!board.guesserIds.includes(playerId) || board.solvedBy.includes(playerId)) {
      return { ...base, correct: false };
    }

    const correct = normalizeGuess(guess) === normalizeGuess(board.word);
    if (!correct) {
      if (this.doubleGuessArmed.has(playerId)) {
        this.doubleGuessArmed.delete(playerId);
        this.cb.onLog("Çift tahmin jokeri bir yanlışı affetti.");
      }
      // TODO: penalties / guess cooldown for wrong answers
      return { ...base, correct: false };
    }

    board.solvedBy.push(playerId);
    if (this.mode === "duel") {
      this.cb.onScore(playerId, 1);
      this.winnerIds = [playerId];
      this.finish();
    } else {
      // Party: earlier stage => more points.
      const points = Math.max(1, board.stages.length - board.revealedCount + 1) * 100;
      this.cb.onScore(playerId, points);
      if (board.guesserIds.every((id) => board.solvedBy.includes(id))) this.finish();
      else this.cb.onChange();
    }
    return { ...base, correct: true };
  }

  async useJoker(playerId: string, boardId: string, joker: JokerType): Promise<void> {
    const used = this.usedJokers.get(playerId) ?? new Set<JokerType>();
    if (used.has(joker) || this.phase !== "revealing") return;
    const board = this.boards.find((b) => b.id === boardId);
    if (!board || !board.guesserIds.includes(playerId)) return;
    used.add(joker);
    this.usedJokers.set(playerId, used);

    switch (joker) {
      case "doubleGuess":
        this.doubleGuessArmed.add(playerId);
        break;
      case "animate": {
        const current = board.stages[board.revealedCount - 1]?.imageUrl;
        if (current) board.videoUrl = (await falApi.animate(current)) ?? undefined;
        break;
      }
      case "audioHint":
        board.audioUrl = (await falApi.audioHint(board.word)) ?? undefined;
        break;
    }
    this.cb.onLog(`Joker kullanıldı: ${joker}`);
    this.cb.onChange();
  }

  jokersLeft(playerId: string): JokerType[] {
    const used = this.usedJokers.get(playerId) ?? new Set();
    return (["doubleGuess", "animate", "audioHint"] as JokerType[]).filter((j) => !used.has(j));
  }

  private finish(): void {
    if (this.phase === "finished") return;
    this.phase = "finished";
    this.nextRevealAt = null;
    if (this.timer) clearTimeout(this.timer);
    for (const b of this.boards) b.revealedCount = b.stages.length;
    this.cb.onChange();
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
  }

  /** Board view safe to send to clients: hides unrevealed stages and the word. */
  publicBoards(): BoardPublic[] {
    const finished = this.phase === "finished";
    return this.boards.map((b) => ({
      id: b.id,
      ownerId: b.ownerId,
      guesserIds: b.guesserIds,
      stages: b.stages.slice(0, b.revealedCount),
      revealedCount: b.revealedCount,
      totalStages: b.stages.length || STAGES_PER_WORD,
      word: finished ? b.word : undefined,
      solvedBy: b.solvedBy[0],
      videoUrl: b.videoUrl,
      audioUrl: b.audioUrl,
    }));
  }

  private waitUntil(pred: () => unknown, everyMs = 250): Promise<void> {
    return new Promise((resolve) => {
      const tick = () => (this.disposed || pred() ? resolve() : setTimeout(tick, everyMs));
      tick();
    });
  }
}
