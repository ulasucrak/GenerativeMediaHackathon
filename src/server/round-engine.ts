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
import type { BoardPublic, GameMode, GuessResult, JokerType, RoundPhase } from "../shared/types";
import * as falApi from "./fal";
import { DrawingJob } from "./drawing-job";

export const REVEAL_INTERVAL_MS = Number(process.env.REVEAL_INTERVAL_MS ?? 8000);
export const STAGES_PER_WORD = Number(process.env.STAGES_PER_WORD ?? 5);

export interface BoardSpec {
  ownerId: string | "ai";
  word: string;
  guesserIds: string[];
  /** Pre-started generation for this word, if any (see Room.pickWord). */
  job?: DrawingJob;
}

interface Board {
  id: string;
  ownerId: string | "ai";
  word: string;
  guesserIds: string[];
  job: DrawingJob;
  revealedCount: number;
  guesses: { playerId: string; text: string }[];
  solvedBy: string[]; // party mode: several players can solve
  videoUrl?: string;
  audioUrl?: string;
}

export interface RoundCallbacks {
  onChange: () => void;
  onLog: (line: string) => void;
  onScore: (playerId: string, points: number) => void;
}

const JOKER_NAMES: Record<JokerType, string> = {
  doubleGuess: "Çift tahmin",
  animate: "Canlandır",
  audioHint: "Sesli ipucu",
};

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
  private unsubscribers: (() => void)[] = [];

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
      job: s.job && !s.job.error ? s.job : new DrawingJob(s.word, STAGES_PER_WORD),
      revealedCount: 0,
      guesses: [],
      solvedBy: [],
    }));
  }

  /** Wait for stage 1 of every board, then start the synced reveal loop. */
  async start(): Promise<void> {
    this.phase = "generating";
    for (const b of this.boards) {
      this.unsubscribers.push(
        b.job.onUpdate(() => {
          if (b.job.error && this.phase !== "finished") {
            this.cb.onLog(`Çizim hatası: ${b.job.error}`);
            // A board that can't be drawn would stall the synced reveal.
            this.finish();
          } else this.cb.onChange();
        }),
      );
    }
    this.cb.onChange();
    await this.waitUntil(() => this.phase === "finished" || this.boards.every((b) => b.job.readyCount > 0));
    if (this.disposed || (this.phase as RoundPhase) === "finished") return;
    this.phase = "revealing";
    this.revealNext();
  }

  /** Reveal the next stage on all boards, in sync. Waits if a stage isn't generated yet. */
  private revealNext(): void {
    if (this.disposed || this.phase !== "revealing") return;
    const canReveal = this.boards.every(
      (b) => b.revealedCount < b.job.readyCount,
    );
    if (!canReveal) {
      // Next stage still generating: poll quietly, keep the visible countdown as is.
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => this.revealNext(), 500);
      return;
    }
    for (const b of this.boards) b.revealedCount++;
    const lastStage = this.boards.every((b) => b.job.stages.length > 0 && b.revealedCount >= b.job.stages.length);
    // After the last stage, give one more interval to guess, then end the round.
    this.schedule(() => (lastStage ? this.finish() : this.revealNext()));
    // Broadcast after scheduling so clients get the fresh nextRevealAt.
    this.cb.onChange();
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
      board.guesses = [...board.guesses.slice(-19), { playerId, text: guess.trim() }];
      this.cb.onChange();
      if (this.doubleGuessArmed.has(playerId)) {
        this.doubleGuessArmed.delete(playerId);
        this.cb.onLog("Çift tahmin jokeri bir yanlışı affetti.");
      }
      // TODO: penalties / guess cooldown for wrong answers
      return { ...base, correct: false };
    }

    board.solvedBy.push(playerId);
    // Earlier stage => more points: stage 1 = 400, 2 = 300, 3 = 200, later = 100.
    const stagePoints = Math.max(100, 500 - 100 * Math.max(1, board.revealedCount));
    if (this.mode === "duel") {
      this.cb.onScore(playerId, stagePoints);
      this.winnerIds = [playerId];
      this.finish();
    } else {
      // Party: earlier stage => more points.
      this.cb.onScore(playerId, stagePoints);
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
    const label = JOKER_NAMES[joker];
    if (joker !== "doubleGuess") this.cb.onLog(`${label} jokeri hazırlanıyor…`);
    this.cb.onChange();

    switch (joker) {
      case "doubleGuess":
        this.doubleGuessArmed.add(playerId);
        break;
      case "animate": {
        const current = board.job.stages[board.revealedCount - 1]?.imageUrl;
        if (current) board.videoUrl = (await falApi.animate(current)) ?? undefined;
        break;
      }
      case "audioHint":
        board.audioUrl = (await falApi.audioHint(board.word)) ?? undefined;
        break;
    }
    const noEffect = joker !== "doubleGuess" && falApi.MOCK_MODE;
    this.cb.onLog(`${label} jokeri kullanıldı${noEffect ? " (mock modda etkisi yok)" : ""}.`);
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
    // Show whatever has been drawn so far and stop paying for the rest.
    for (const b of this.boards) {
      b.revealedCount = b.job.readyCount;
      b.job.cancel();
    }
    this.cb.onChange();
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    for (const off of this.unsubscribers) off();
    for (const b of this.boards) b.job.cancel();
  }

  /** Board view safe to send to clients: hides unrevealed stages and the word. */
  publicBoards(): BoardPublic[] {
    const finished = this.phase === "finished";
    return this.boards.map((b) => ({
      id: b.id,
      ownerId: b.ownerId,
      guesserIds: b.guesserIds,
      stages: b.job.stages.slice(0, b.revealedCount),
      revealedCount: b.revealedCount,
      totalStages: b.job.stages.length || STAGES_PER_WORD,
      wordPattern: b.word.trim().split(/\s+/).map((w) => [...w].length),
      guesses: b.guesses,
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
