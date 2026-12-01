/**
 * Types shared between the server (socket handlers, round engine) and the
 * browser client. Keep this file free of Node- or DOM-only imports.
 */

/** duel: one round per word pick. party: AI picks, everyone guesses.
 *  match: best-of series (BO3 / BO5) of duel rounds, with word pick and scenes between turs. */
export type GameMode = "duel" | "party" | "match" | "edu";

/** Eğitim modu (tek cihaz): sınıf, MEB konusu ve oturum sayaçları. */
export interface EduPublic {
  grade: number;
  /** Seçili konu (src/shared/curriculum.ts), null = konu seçim ekranı. */
  categoryId: string | null;
  played: number;
  solved: number;
  /** Next word's drawing is already being prepared (start will be quick). */
  nextReady: boolean;
}

export type MatchPhase = "turIntro" | "wordPick" | "playing" | "turEnd" | "matchEnd";

export interface MatchPublic {
  phase: MatchPhase;
  turNo: number;
  /** Tur wins per player id. */
  wins: Record<string, number>;
  winsNeeded: number;
  maxTurs: number;
  phaseStartedAt: number;
  phaseEndsAt: number | null;
  /** Players that locked their word in this tur. */
  lockedIds: string[];
  lastTur: { turNo: number; winnerId: string | null; solvedOwnerId: string | null; step: number } | null;
  matchWinnerId: string | null;
}

export type JokerType =
  | "doubleGuess" // pure rule: +1 guess on the current drawing step
  | "extraTime" // pure rule: +5 seconds on the current step
  | "audioHint"; // fal: spoken + written hint about the word

export const JOKERS: JokerType[] = ["doubleGuess", "extraTime", "audioHint"];
export const EXTRA_TIME_MS = 5000;

export type JokerStatus = "ready" | "working" | "active" | "used" | "failed" | "off";

/** Host-adjustable game settings (lobby). */
export interface GameSettings {
  /** Minimum seconds each drawing step stays on screen. */
  stepSeconds: number;
  /** Drawing steps per word. */
  stages: number;
  /** Guesses per step (before jokers). */
  guessesPerStep: number;
  jokers: boolean;
  /** Match mode: seconds to pick a word each tur. */
  pickSeconds: number;
  /** Match mode: tur wins needed (2 = best of 3). */
  winsNeeded: number;
}

export const DEFAULT_SETTINGS: GameSettings = { stepSeconds: 10, stages: 5, guessesPerStep: 1, jokers: true, pickSeconds: 30, winsNeeded: 1 };

export const SETTING_OPTIONS = {
  stepSeconds: [6, 8, 10, 15, 20, 30],
  stages: [3, 4, 5, 6],
  guessesPerStep: [1, 2, 3],
  pickSeconds: [15, 30, 45, 60],
  // Duel series: 1 = a single round, 2 = BO3, 3 = BO5
  winsNeeded: [1, 2, 3],
} as const;

export function sanitizeSettings(input: Partial<GameSettings>, base: GameSettings = DEFAULT_SETTINGS): GameSettings {
  const pick = <K extends keyof typeof SETTING_OPTIONS>(k: K, v: unknown): number =>
    (SETTING_OPTIONS[k] as readonly number[]).includes(Number(v)) ? Number(v) : base[k];
  return {
    stepSeconds: input.stepSeconds === undefined ? base.stepSeconds : pick("stepSeconds", input.stepSeconds),
    stages: input.stages === undefined ? base.stages : pick("stages", input.stages),
    guessesPerStep: input.guessesPerStep === undefined ? base.guessesPerStep : pick("guessesPerStep", input.guessesPerStep),
    jokers: input.jokers === undefined ? base.jokers : !!input.jokers,
    pickSeconds: input.pickSeconds === undefined ? base.pickSeconds : pick("pickSeconds", input.pickSeconds),
    winsNeeded: input.winsNeeded === undefined ? base.winsNeeded : pick("winsNeeded", input.winsNeeded),
  };
}

/** Default guesses per drawing step (see GameSettings.guessesPerStep). */
export const GUESSES_PER_STEP = DEFAULT_SETTINGS.guessesPerStep;

/** The characters a player can pick as their avatar. */
export const AVATAR_IDS = ["cat", "bear", "bunny", "frog", "penguin", "fox", "robot", "ghost", "alien", "chick", "panda", "octopus"] as const;
export type AvatarId = (typeof AVATAR_IDS)[number];

export interface PlayerPublic {
  id: string;
  name: string;
  /** Character the player picked (one of AVATAR_IDS), or null for one derived from the id. */
  avatar: string | null;
  connected: boolean;
  score: number;
  /** Whether the player has locked in a secret word this round. */
  hasPickedWord: boolean;
  /** Per joker: ready to use, being prepared, in effect, used up, or failed. */
  jokers: Record<JokerType, JokerStatus>;
  /** Guesses left on the current drawing step of the board this player guesses. */
  guessesLeft: number;
  /** Guesses allowed on the current step (1, or 2 with Çift tahmin). */
  guessesMax: number;
}

export type RoundPhase =
  | "lobby" // waiting for players
  | "picking" // players choose words (duel) / AI picks (party)
  | "generating" // fal is preparing the first stage(s)
  | "revealing" // stages are being revealed step by step, guesses open
  | "finished"; // someone guessed, or stages ran out

/** One drawing step of a word, e.g. "head" -> image with the head added. */
export interface DrawingStage {
  index: number;
  partLabel: string;
  imageUrl: string | null; // null while still generating
}

/**
 * A "board" is the drawing that one word produces.
 * Duel: each player has a board (drawn from their word, guessed by the opponent).
 * Party: a single AI-owned board guessed by everyone.
 */
export interface BoardPublic {
  id: string;
  ownerId: string | "ai";
  /** Players who are trying to guess this board. */
  guesserIds: string[];
  stages: DrawingStage[];
  revealedCount: number;
  totalStages: number;
  /** Stages generated so far (for the "drawing…" progress; images stay hidden). */
  readyCount: number;
  /** What the generator is doing right now (shown while waiting). */
  genStatus: string;
  /** Wrong guesses so far, oldest first (capped). */
  guesses: GuessPublic[];
  /** Only present once the round is finished. */
  word?: string;
  solvedBy?: string;
  hintText?: string;
  audioUrl?: string;
}

/** A wrong guess with its hot/cold rating (arrives a moment after the guess). */
export interface GuessPublic {
  playerId: string;
  text: string;
  /** 0..100: how close the guess is in meaning to the secret word. Undefined while being rated. */
  heat?: number;
  /** Compared with this player's previous guess on the same drawing. */
  trend?: "warmer" | "colder" | "same";
}

/** Absolute hot/cold band of a rated guess. */
export function heatBand(heat: number): "hot" | "warm" | "cold" {
  return heat >= 70 ? "hot" : heat >= 40 ? "warm" : "cold";
}

export interface RoomState {
  code: string;
  mode: GameMode;
  hostId: string;
  settings: GameSettings;
  /** Present in match mode. */
  match?: MatchPublic;
  /** Present in edu mode. */
  edu?: EduPublic;
  /** Server clock, so clients can correct countdowns. */
  serverNow: number;
  players: PlayerPublic[];
  phase: RoundPhase;
  round: number;
  boards: BoardPublic[];
  winnerIds: string[];
  /** Epoch ms when the next stage will be revealed (for countdown UI). */
  nextRevealAt: number | null;
  log: string[];
}

export interface GuessResult {
  correct: boolean;
  boardId: string;
  guess: string;
  /** Why the guess wasn't counted, if it wasn't. */
  rejected?: "noGuessesLeft" | "notRevealing" | "notYourBoard";
  guessesLeft?: number;
}

/* -------------------------- socket.io contracts -------------------------- */

export interface ClientToServerEvents {
  "room:create": (
    p: { name: string; mode: GameMode; avatar?: string },
    ack: (r: { ok: true; code: string; playerId: string } | { ok: false; error: string }) => void,
  ) => void;
  "room:join": (
    p: { code: string; name: string; playerId?: string; avatar?: string },
    ack: (r: { ok: true; playerId: string } | { ok: false; error: string }) => void,
  ) => void;
  "round:suggestWords": (ack: (r: { words: string[] }) => void) => void;
  "round:pickWord": (p: { word: string }) => void;
  "round:start": () => void;
  "round:guess": (p: { boardId: string; guess: string }, ack: (r: GuessResult) => void) => void;
  "round:joker": (p: { boardId: string; joker: JokerType }) => void;
  "round:next": () => void;
  "room:settings": (p: Partial<GameSettings>) => void;
  /** Match mode: lock (or change) your word for this tur. */
  "match:lock": (p: { word: string }) => void;
  /** Edu mode: choose grade and topic (null topic = back to the topic menu). */
  "edu:config": (p: { grade: number; categoryId: string | null }) => void;
  /** Leave the room for good (frees the seat). */
  "room:leave": (ack: () => void) => void;
}

/** Why a word could not be used: not suitable for the game, the drawing failed, or the
 *  drawing service itself is unavailable (no credit, key refused, network down). */
export type WordProblem = "unsuitable" | "failed" | "service";

export interface ServerToClientEvents {
  "room:state": (s: RoomState) => void;
  /** Only to the player who picked it: the word can't be drawn, pick another one. */
  "round:wordRejected": (p: { word: string; reason: WordProblem }) => void;
  /** Only to the owner: the round had already started, so the word was swapped for this one. */
  "round:wordReplaced": (p: { word: string; reason: WordProblem }) => void;
  "room:error": (msg: string) => void;
}
