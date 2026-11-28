/**
 * Types shared between the server (socket handlers, round engine) and the
 * browser client. Keep this file free of Node- or DOM-only imports.
 */

export type GameMode = "duel" | "party";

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
}

export const DEFAULT_SETTINGS: GameSettings = { stepSeconds: 10, stages: 5, guessesPerStep: 1, jokers: true };

export const SETTING_OPTIONS = {
  stepSeconds: [6, 8, 10, 15, 20, 30],
  stages: [3, 4, 5, 6],
  guessesPerStep: [1, 2, 3],
} as const;

export function sanitizeSettings(input: Partial<GameSettings>, base: GameSettings = DEFAULT_SETTINGS): GameSettings {
  const pick = <K extends keyof typeof SETTING_OPTIONS>(k: K, v: unknown): number =>
    (SETTING_OPTIONS[k] as readonly number[]).includes(Number(v)) ? Number(v) : base[k];
  return {
    stepSeconds: input.stepSeconds === undefined ? base.stepSeconds : pick("stepSeconds", input.stepSeconds),
    stages: input.stages === undefined ? base.stages : pick("stages", input.stages),
    guessesPerStep: input.guessesPerStep === undefined ? base.guessesPerStep : pick("guessesPerStep", input.guessesPerStep),
    jokers: input.jokers === undefined ? base.jokers : !!input.jokers,
  };
}

/** Default guesses per drawing step (see GameSettings.guessesPerStep). */
export const GUESSES_PER_STEP = DEFAULT_SETTINGS.guessesPerStep;

export interface PlayerPublic {
  id: string;
  name: string;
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
  /** Letters per word of the secret, e.g. "deniz feneri" -> [5, 6]. Drives the letter tiles. */
  wordPattern: number[];
  /** Wrong guesses so far, oldest first (capped). */
  guesses: { playerId: string; text: string }[];
  /** Only present once the round is finished. */
  word?: string;
  solvedBy?: string;
  hintText?: string;
  audioUrl?: string;
}

export interface RoomState {
  code: string;
  mode: GameMode;
  hostId: string;
  settings: GameSettings;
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
    p: { name: string; mode: GameMode },
    ack: (r: { ok: true; code: string; playerId: string } | { ok: false; error: string }) => void,
  ) => void;
  "room:join": (
    p: { code: string; name: string; playerId?: string },
    ack: (r: { ok: true; playerId: string } | { ok: false; error: string }) => void,
  ) => void;
  "round:suggestWords": (ack: (r: { words: string[] }) => void) => void;
  "round:pickWord": (p: { word: string }) => void;
  "round:start": () => void;
  "round:guess": (p: { boardId: string; guess: string }, ack: (r: GuessResult) => void) => void;
  "round:joker": (p: { boardId: string; joker: JokerType }) => void;
  "round:next": () => void;
  "room:settings": (p: Partial<GameSettings>) => void;
}

export interface ServerToClientEvents {
  "room:state": (s: RoomState) => void;
  "room:error": (msg: string) => void;
}
