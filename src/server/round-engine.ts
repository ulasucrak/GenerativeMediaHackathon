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
import { foldTurkish } from "../shared/curriculum";
import { nanoid } from "nanoid";
import { DEFAULT_SETTINGS, EXTRA_TIME_MS, JOKERS, type GameSettings, type JokerStatus } from "../shared/types";
import type { BoardPublic, GameMode, GuessPublic, GuessResult, JokerType, RoundPhase, WordProblem } from "../shared/types";
import * as falApi from "./fal";
import { DrawingJob } from "./drawing-job";

export const REVEAL_INTERVAL_MS = Number(process.env.REVEAL_INTERVAL_MS ?? 8000);
export const STAGES_PER_WORD = Number(process.env.STAGES_PER_WORD ?? 5);
/** Stages each board should have ready before the reveal starts (keeps a buffer ahead). */
// If set, wait for this many ready stages per board. Otherwise the start is
// predictive: begin as soon as the remaining stages are expected to arrive before
// their reveal time, so step transitions never wait on generation.
// Default (like the first version): start as soon as stage 1 is ready on every board.
// START_BUFFER=predictive starts once the remaining stages should arrive in time.
export const START_BUFFER = process.env.START_BUFFER === "predictive" ? null : Number(process.env.START_BUFFER ?? 1);
/** Never hold the start longer than this once stage 1 is ready, ms. */
const START_BUFFER_MAX_WAIT_MS = 20000;

export interface BoardSpec {
  ownerId: string | "ai";
  word: string;
  guesserIds: string[];
  /** Pre-started generation for this word, if any (see Room.pickWord). */
  job?: DrawingJob;
  /** Edu mode: also accept the guess with Turkish letters typed as ASCII ("zurafa"). */
  lenient?: boolean;
  /** Edu mode: words to swap in if this one can't be drawn (instead of a random suggestion). */
  replacementWords?: string[];
}

interface Board {
  id: string;
  ownerId: string | "ai";
  word: string;
  guesserIds: string[];
  job: DrawingJob;
  revealedCount: number;
  guesses: GuessPublic[];
  solvedBy: string[]; // party mode: several players can solve
  /** How many times this board's word was swapped because it could not be drawn. */
  replaced: number;
  replacing: boolean;
  lenient?: boolean;
  replacementWords?: string[];
  hintText?: string;
  audioUrl?: string;
}

export interface RoundCallbacks {
  onChange: () => void;
  onLog: (line: string) => void;
  onScore: (playerId: string, points: number) => void;
  /** A board's word could not be drawn and was swapped for another one (tell the owner). */
  onWordReplaced?: (ownerId: string | "ai", word: string, reason: WordProblem) => void;
}

/** A word that can't be drawn is swapped at most this many times per board, then the round is called off. */
const MAX_WORD_REPLACEMENTS = 2;
/** Shown when the drawing service can't be reached (no credit, key refused, network). */
export const SERVICE_DOWN_TEXT = "Çizim servisine şu an ulaşılamıyor, tur iptal edildi. Biraz sonra tekrar deneyin.";
/** Used when even the word suggester is unavailable. */
const SAFE_WORDS = ["kedi", "ev", "araba", "balık", "ağaç", "şemsiye", "bisiklet", "güneş", "gemi", "çiçek"];

/** A guess must be this many points away from the previous one to count as warmer/colder. */
const HEAT_TREND_MARGIN = 5;

const JOKER_NAMES: Record<JokerType, string> = {
  doubleGuess: "Çift tahmin",
  extraTime: "+5 saniye",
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
  /** playerId -> guesses used / extra guesses on a given step. */
  private stepGuesses = new Map<string, { step: number; used: number; extra: number }>();
  private jokerState = new Map<string, Record<JokerType, JokerStatus>>();
  private disposed = false;
  private unsubscribers: (() => void)[] = [];

  private readonly intervalMs: number;
  private readonly guessesPerStep: number;
  private readonly settings: GameSettings;
  private pendingFn: (() => void) | null = null;

  constructor(
    private readonly mode: GameMode,
    specs: BoardSpec[],
    private readonly cb: RoundCallbacks,
    settings: Partial<GameSettings> = {},
  ) {
    this.settings = { ...DEFAULT_SETTINGS, stepSeconds: REVEAL_INTERVAL_MS / 1000, stages: STAGES_PER_WORD, ...settings };
    this.intervalMs = this.settings.stepSeconds * 1000;
    this.guessesPerStep = this.settings.guessesPerStep;
    this.boards = specs.map((s) => ({
      id: nanoid(8),
      ownerId: s.ownerId,
      word: s.word,
      guesserIds: s.guesserIds,
      // A pre-started job that already failed is kept: start() swaps the word.
      job: s.job && s.job.stageCount === this.settings.stages ? s.job : new DrawingJob(s.word, this.settings.stages),
      revealedCount: 0,
      guesses: [],
      solvedBy: [],
      replaced: 0,
      replacing: false,
      lenient: s.lenient,
      replacementWords: s.replacementWords,
    }));
  }

  /** Wait for stage 1 of every board, then start the synced reveal loop. */
  async start(): Promise<void> {
    this.phase = "generating";
    for (const b of this.boards) {
      this.watch(b);
      if (b.job.error) void this.replaceWord(b);
    }
    this.cb.onChange();
    // Wait for stage 1 everywhere, then a little longer for a buffer of START_BUFFER
    // stages so the reveal doesn't immediately stall on the next generation.
    await this.waitUntil(() => this.phase === "finished" || this.boards.every((b) => b.job.readyCount > 0));
    const firstReadyAt = Date.now();
    await this.waitUntil(
      () =>
        this.phase === "finished" ||
        Date.now() - firstReadyAt > START_BUFFER_MAX_WAIT_MS * 3 ||
        this.boards.every((b) =>
          START_BUFFER !== null
            ? b.job.readyCount >= Math.min(START_BUFFER, b.job.stages.length || START_BUFFER)
            : this.onSchedule(b.job),
        ),
    );
    if (this.disposed || (this.phase as RoundPhase) === "finished") return;
    this.phase = "revealing";
    this.revealNext();
  }

  /** Follow a board's drawing job; a failed job gets its word swapped instead of breaking the round. */
  private watch(b: Board): void {
    const job = b.job;
    this.unsubscribers.push(
      job.onUpdate(() => {
        if (b.job !== job || this.disposed) return; // an old, replaced job
        if (job.error && this.phase !== "finished") void this.replaceWord(b);
        else this.cb.onChange();
      }),
    );
  }

  /**
   * The word of this board can't be drawn (the planner refused it, or the drawing
   * failed). Before the reveal starts we swap it for a suggested word and tell the
   * owner, so the round and the match go on. Later than that, or after too many
   * tries, the round ends with a plain message. The raw error never reaches players.
   */
  private async replaceWord(b: Board): Promise<void> {
    if (b.replacing || this.disposed || this.phase === "finished") return;
    const reason: WordProblem = b.job.errorKind ?? "failed";
    // The drawing service itself is down (e.g. no credit left): another word would fail
    // the same way, and swapping the player's word for a random one only confuses them.
    if (reason === "service") {
      this.cb.onLog(SERVICE_DOWN_TEXT);
      this.finish();
      return;
    }
    if (this.phase !== "generating" || b.replaced >= MAX_WORD_REPLACEMENTS) {
      this.cb.onLog("Çizim hazırlanamadı, bu tur iptal edildi.");
      this.finish();
      return;
    }
    b.replacing = true;
    b.replaced++;
    this.cb.onLog(reason === "unsuitable" ? "Seçilen kelime bu oyun için uygun değil, yerine yeni bir kelime seçiliyor…" : "Kelime çizilemedi, yerine yeni bir kelime seçiliyor…");
    const taken = new Set(this.boards.map((x) => normalizeGuess(x.word)));
    let word = b.replacementWords?.find((w) => !taken.has(normalizeGuess(w))) ?? "";
    if (word) b.replacementWords = b.replacementWords!.filter((w) => w !== word);
    if (!word) try {
      word = (await falApi.suggestWords(3)).find((w) => !taken.has(normalizeGuess(w))) ?? "";
    } catch (err) {
      console.warn("[round] word suggestion failed:", (err as Error).message);
    }
    if (!word) {
      const free = SAFE_WORDS.filter((w) => !taken.has(normalizeGuess(w)));
      word = free[Math.floor(Math.random() * free.length)];
    }
    b.replacing = false;
    if (this.disposed || (this.phase as RoundPhase) === "finished") return;
    b.job.cancel();
    b.word = word;
    b.job = new DrawingJob(word, this.settings.stages);
    this.watch(b);
    this.cb.onWordReplaced?.(b.ownerId, word, reason);
    this.cb.onLog("Yeni kelime seçildi, çizim hazırlanıyor.");
  }

  /** True if, starting now, every later stage of this job should be ready before its reveal. */
  private onSchedule(job: DrawingJob): boolean {
    const n = job.stages.length;
    if (!n || job.readyCount === 0) return false;
    if (job.done || job.readyCount >= n) return true;
    const now = Date.now();
    for (let k = job.readyCount; k < n; k++) {
      // stage k (0-based) is revealed at now + k * interval
      if (job.estimateReadyAt(k) > now + k * this.intervalMs - 1000) return false;
    }
    return true;
  }

  /** When every board will have stage `index` ready (epoch ms). */
  private stageReadyAt(index: number): number {
    return Math.max(...this.boards.map((b) => b.job.estimateReadyAt(index)));
  }

  /** Reveal the next stage on all boards, in sync. Waits if a stage isn't generated yet. */
  private revealNext(): void {
    if (this.disposed || this.phase !== "revealing") return;
    const canReveal = this.boards.every(
      (b) => b.revealedCount < b.job.readyCount,
    );
    if (!canReveal) {
      // Next stage is late. Move the visible countdown to the new estimate (so the
      // timer never sits at 0) and poll until it's there.
      const eta = Math.max(Date.now() + 1000, this.stageReadyAt(this.boards[0].revealedCount) + 500);
      const shouldBroadcast = !this.nextRevealAt || Math.abs(eta - this.nextRevealAt) > 1500;
      if (shouldBroadcast) this.nextRevealAt = eta;
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => this.revealNext(), 500);
      if (shouldBroadcast) this.cb.onChange();
      return;
    }
    for (const b of this.boards) b.revealedCount++;
    const lastStage = this.boards.every((b) => b.job.stages.length > 0 && b.revealedCount >= b.job.stages.length);
    // Step length: at least REVEAL_INTERVAL_MS, longer if the next stage won't be ready by then.
    const nextIndex = this.boards[0].revealedCount;
    // Always check again after one interval; if the next stage isn't there yet the
    // not-ready branch above moves the countdown to its ETA and polls, so an early
    // finish is revealed right away instead of waiting for a pessimistic estimate.
    void nextIndex;
    const wait = this.intervalMs;
    // After the last stage, give one more interval to guess, then end the round.
    this.schedule(() => (lastStage ? this.finish() : this.revealNext()), wait);
    // Broadcast after scheduling so clients get the fresh nextRevealAt.
    this.cb.onChange();
  }

  private schedule(fn: () => void, ms = this.intervalMs): void {
    if (this.timer) clearTimeout(this.timer);
    this.nextRevealAt = Date.now() + ms;
    this.pendingFn = fn;
    this.timer = setTimeout(fn, ms);
  }

  private stepEntry(playerId: string, step: number) {
    let e = this.stepGuesses.get(playerId);
    if (!e || e.step !== step) {
      e = { step, used: 0, extra: 0 };
      this.stepGuesses.set(playerId, e);
    }
    return e;
  }

  /** Guess budget on the current step of the board this player guesses. */
  guessBudget(playerId: string): { left: number; max: number } {
    const board = this.boards.find((b) => b.guesserIds.includes(playerId));
    if (!board || this.phase !== "revealing" || board.solvedBy.includes(playerId)) return { left: 0, max: this.guessesPerStep };
    const e = this.stepEntry(playerId, board.revealedCount);
    const max = this.guessesPerStep + e.extra;
    return { left: Math.max(0, max - e.used), max };
  }

  guess(playerId: string, boardId: string, raw: string): GuessResult {
    const guess = raw.trim().slice(0, 64);
    const board = this.boards.find((b) => b.id === boardId);
    const base = { boardId, guess };
    if (!board || this.phase !== "revealing") return { ...base, correct: false, rejected: "notRevealing" };
    if (!board.guesserIds.includes(playerId) || board.solvedBy.includes(playerId)) {
      return { ...base, correct: false, rejected: "notYourBoard" };
    }
    // One guess per drawing step (two with the Çift tahmin joker).
    const e = this.stepEntry(playerId, board.revealedCount);
    if (e.used >= this.guessesPerStep + e.extra) return { ...base, correct: false, rejected: "noGuessesLeft", guessesLeft: 0 };
    e.used++;
    const guessesLeft = this.guessesPerStep + e.extra - e.used;

    const correct =
      normalizeGuess(guess) === normalizeGuess(board.word) ||
      (!!board.lenient && foldTurkish(normalizeGuess(guess)) === foldTurkish(normalizeGuess(board.word)));
    if (!correct) {
      const entry: GuessPublic = { playerId, text: guess };
      board.guesses = [...board.guesses.slice(-19), entry];
      this.cb.onChange();
      void this.rateGuess(board, entry);
      return { ...base, correct: false, guessesLeft };
    }

    board.solvedBy.push(playerId);
    // Earlier stage => more points: stage 1 = 400, 2 = 300, 3 = 200, later = 100.
    const stagePoints = Math.max(100, 500 - 100 * Math.max(1, board.revealedCount));
    this.cb.onScore(playerId, stagePoints);
    if (this.mode === "duel") {
      this.winnerIds = [playerId];
      this.finish();
    } else {
      if (board.guesserIds.every((id) => board.solvedBy.includes(id))) {
        this.winnerIds = [...board.solvedBy];
        this.finish();
      }
      else this.cb.onChange();
    }
    return { ...base, correct: true, guessesLeft };
  }

  /**
   * Hot/cold: rate a wrong guess against the secret word (LLM, ~1-2 s, in the
   * background) and compare it with the same player's previous guess on this board.
   */
  private async rateGuess(board: Board, entry: GuessPublic): Promise<void> {
    const earlier = board.guesses.filter((g) => g !== entry && g.playerId === entry.playerId && g.heat !== undefined);
    try {
      const heat = await falApi.guessHeat(board.word, entry.text, earlier.map((g) => ({ text: g.text, heat: g.heat! })));
      if (this.disposed) return;
      entry.heat = heat;
      const prev = earlier.at(-1);
      if (prev) entry.trend = heat > prev.heat! + HEAT_TREND_MARGIN ? "warmer" : heat < prev.heat! - HEAT_TREND_MARGIN ? "colder" : "same";
      this.cb.onChange();
    } catch (err) {
      console.warn("[heat]", (err as Error).message);
    }
  }

  jokers(playerId: string): Record<JokerType, JokerStatus> {
    let st = this.jokerState.get(playerId);
    if (!st) {
      const initial: JokerStatus = this.settings.jokers ? "ready" : "off";
      st = { doubleGuess: initial, extraTime: initial, audioHint: initial };
      this.jokerState.set(playerId, st);
    }
    return st;
  }

  async useJoker(playerId: string, boardId: string, joker: JokerType): Promise<void> {
    const st = this.jokers(playerId);
    if (st[joker] !== "ready" || this.phase !== "revealing") return;
    const board = this.boards.find((b) => b.id === boardId);
    if (!board || !board.guesserIds.includes(playerId) || board.solvedBy.includes(playerId)) return;
    const label = JOKER_NAMES[joker];

    if (joker === "doubleGuess") {
      // +1 guess on the step you're on right now.
      this.stepEntry(playerId, board.revealedCount).extra += 1;
      st.doubleGuess = "used";
      this.cb.onLog(`${label}: bu adımda bir tahmin hakkın daha var.`);
      return;
    }

    if (joker === "extraTime") {
      // +5 s before the next part (shared clock, so both players get it in a duel).
      if (!this.nextRevealAt || !this.pendingFn || !this.timer) return;
      clearTimeout(this.timer);
      this.nextRevealAt += EXTRA_TIME_MS;
      this.timer = setTimeout(this.pendingFn, Math.max(0, this.nextRevealAt - Date.now()));
      st.extraTime = "used";
      this.cb.onLog(`${label}: sonraki parçaya 5 saniye eklendi.`);
      return;
    }

    st[joker] = "working";
    this.cb.onLog(`${label} hazırlanıyor…`);
    try {
      {
        const hint = await falApi.audioHint(board.word);
        board.hintText = hint.text;
        board.audioUrl = hint.audioUrl ?? undefined;
      }
      st[joker] = "used";
      this.cb.onLog(`${label} hazır!`);
    } catch (err) {
      console.warn(`[joker] ${joker}:`, (err as Error).message);
      st[joker] = "failed";
      this.cb.onLog(`${label} şu an çalışmadı.`);
    }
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
      readyCount: b.job.readyCount,
      genStatus: b.job.status,
      guesses: b.guesses,
      word: finished ? b.word : undefined,
      solvedBy: b.solvedBy[0],
      hintText: b.hintText,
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
