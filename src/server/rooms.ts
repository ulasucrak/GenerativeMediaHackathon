/**
 * In-memory room store. Good enough for a hackathon demo on a single server.
 * TODO: move to Redis if we ever need more than one instance.
 */
import { customAlphabet, nanoid } from "nanoid";
import { DEFAULT_SETTINGS, sanitizeSettings, type GameMode, type GameSettings, type RoomState } from "../shared/types";
import { REVEAL_INTERVAL_MS, RoundEngine, STAGES_PER_WORD, type BoardSpec } from "./round-engine";
import { DrawingJob } from "./drawing-job";
import * as falApi from "./fal";

const roomCode = customAlphabet("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 5);

interface Player {
  id: string;
  name: string;
  socketId: string | null;
  score: number;
  pickedWord: string | null;
  /** Drawing chain started the moment the word was picked. */
  job: DrawingJob | null;
}

export class Room {
  readonly code = roomCode();
  readonly players = new Map<string, Player>();
  hostId = "";
  round = 0;
  engine: RoundEngine | null = null;
  phase: RoomState["phase"] = "lobby";
  log: string[] = [];
  settings: GameSettings = sanitizeSettings({ stepSeconds: REVEAL_INTERVAL_MS / 1000, stages: STAGES_PER_WORD }, DEFAULT_SETTINGS);

  constructor(
    readonly mode: GameMode,
    private readonly broadcast: (room: Room) => void,
  ) {}

  get maxPlayers(): number {
    return this.mode === "duel" ? 2 : 30;
  }

  addPlayer(name: string, socketId: string, existingId?: string): Player | null {
    const existing = existingId ? this.players.get(existingId) : undefined;
    if (existing) {
      existing.socketId = socketId;
      return existing;
    }
    if (this.players.size >= this.maxPlayers) return null;
    const p: Player = { id: nanoid(10), name: name.slice(0, 24) || "Oyuncu", socketId, score: 0, pickedWord: null, job: null };
    this.players.set(p.id, p);
    if (!this.hostId) this.hostId = p.id;
    return p;
  }

  disconnect(socketId: string): void {
    for (const p of this.players.values()) if (p.socketId === socketId) p.socketId = null;
  }

  pickWord(playerId: string, word: string): void {
    const p = this.players.get(playerId);
    if (!p || (this.phase !== "lobby" && this.phase !== "picking")) return;
    const w = word.trim().slice(0, 40) || null;
    if (w === p.pickedWord) return;
    p.pickedWord = w;
    // Start drawing right away so the chain is (mostly) ready when the round starts.
    p.job?.cancel();
    p.job = w ? new DrawingJob(w, this.settings.stages) : null;
    this.phase = "picking";
    this.broadcast(this);
  }

  /** Host changes settings in the lobby. Restarts pre-drawn words if the step count changed. */
  updateSettings(patch: Partial<GameSettings>): void {
    if (this.engine && this.engine.phase !== "finished") return;
    const next = sanitizeSettings(patch, this.settings);
    const stagesChanged = next.stages !== this.settings.stages;
    this.settings = next;
    if (stagesChanged) {
      for (const p of this.players.values()) {
        if (!p.pickedWord) continue;
        p.job?.cancel();
        p.job = new DrawingJob(p.pickedWord, next.stages);
      }
    }
    this.broadcast(this);
  }

  canStart(): boolean {
    const ps = [...this.players.values()];
    if (this.mode === "duel") return ps.length === 2 && ps.every((p) => p.pickedWord);
    return ps.length >= 1;
  }

  async startRound(): Promise<void> {
    if (!this.canStart() || (this.engine && this.engine.phase !== "finished")) return;
    this.engine?.dispose();
    this.round++;
    const ps = [...this.players.values()];

    let specs: BoardSpec[];
    if (this.mode === "duel") {
      const [a, b] = ps;
      specs = [
        { ownerId: a.id, word: a.pickedWord!, guesserIds: [b.id], job: a.job ?? undefined },
        { ownerId: b.id, word: b.pickedWord!, guesserIds: [a.id], job: b.job ?? undefined },
      ];
    } else {
      const [word] = await falApi.suggestWords(1);
      specs = [{ ownerId: "ai", word, guesserIds: ps.map((p) => p.id) }];
    }

    this.engine = new RoundEngine(
      this.mode,
      specs,
      {
      onChange: () => this.broadcast(this),
      onLog: (line) => this.pushLog(line),
      onScore: (pid, pts) => {
        const p = this.players.get(pid);
        if (p) p.score += pts;
      },
      },
      this.settings,
    );
    for (const p of ps) {
      p.pickedWord = null;
      p.job = null; // now owned by the engine
    }
    void this.engine.start();
  }

  pushLog(line: string): void {
    this.log = [...this.log.slice(-19), line];
    this.broadcast(this);
  }

  toState(): RoomState {
    const e = this.engine;
    return {
      code: this.code,
      mode: this.mode,
      hostId: this.hostId,
      settings: this.settings,
      round: this.round,
      phase: e ? e.phase : this.phase,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        connected: p.socketId !== null,
        score: p.score,
        hasPickedWord: !!p.pickedWord,
        jokers: e
          ? e.jokers(p.id)
          : { doubleGuess: this.settings.jokers ? "ready" : "off", extraTime: this.settings.jokers ? "ready" : "off", audioHint: this.settings.jokers ? "ready" : "off" },
        guessesLeft: e ? e.guessBudget(p.id).left : 0,
        guessesMax: e ? e.guessBudget(p.id).max : this.settings.guessesPerStep,
      })),
      boards: e ? e.publicBoards() : [],
      winnerIds: e?.winnerIds ?? [],
      nextRevealAt: e?.nextRevealAt ?? null,
      log: this.log,
    };
  }
}

export class RoomManager {
  private rooms = new Map<string, Room>();

  constructor(private readonly broadcast: (room: Room) => void) {}

  create(mode: GameMode): Room {
    const room = new Room(mode, this.broadcast);
    this.rooms.set(room.code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  all(): Room[] {
    return [...this.rooms.values()];
  }
}
