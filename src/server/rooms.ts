/**
 * In-memory room store. Good enough for a hackathon demo on a single server.
 * TODO: move to Redis if we ever need more than one instance.
 */
import { customAlphabet, nanoid } from "nanoid";
import { categoryById } from "../shared/curriculum";
import { AVATAR_IDS, DEFAULT_SETTINGS, sanitizeSettings, type EduPublic, type GameMode, type GameSettings, type MatchPublic, type RoomState, type WordProblem } from "../shared/types";
import { REVEAL_INTERVAL_MS, RoundEngine, STAGES_PER_WORD, type BoardSpec } from "./round-engine";
import { DrawingJob } from "./drawing-job";
import * as falApi from "./fal";

const TUR_INTRO_MS = 3500;
const TUR_END_MS = 6000;
/** Match: time to look at the revealed drawings before the curtain closes. */
const REVEAL_HOLD_MS = 2500;

const roomCode = customAlphabet("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 5);

interface Player {
  id: string;
  name: string;
  avatar: string | null;
  socketId: string | null;
  score: number;
  pickedWord: string | null;
  /** Drawing chain started the moment the word was picked. */
  job: DrawingJob | null;
}

/** Private message to one player (only their own socket gets it). */
export type Notify = (
  socketId: string,
  event: "round:wordRejected" | "round:wordReplaced",
  payload: { word: string; reason: WordProblem },
) => void;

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
    // A duel room becomes "match" (and back) when the host picks BO3 / BO5 in the settings.
    public mode: GameMode,
    private readonly broadcast: (room: Room) => void,
    private readonly notify: Notify = () => {},
  ) {
    if (mode === "edu") {
      // Children: a bit more time per step and two guesses per step.
      this.settings = sanitizeSettings({ stepSeconds: 15, guessesPerStep: 2 }, this.settings);
      this.edu = { grade: 3, categoryId: null, played: 0, solved: 0, nextReady: false };
    }
  }

  /* ------------------------------- edu mode ------------------------------- */
  // Single device, no opponent: the child picks a grade and a MEB topic, the AI draws
  // words from that topic one after another. The next word is drawn in the background
  // while the result card is on screen, so "Sonraki kelime" starts almost at once.

  edu: EduPublic | null = null;
  /** Words already played per topic in this session (a topic starts over once all are used). */
  private eduUsed = new Map<string, Set<string>>();
  private eduNext: { word: string; job: DrawingJob; categoryId: string } | null = null;
  private eduCountedRound = 0;

  private eduPickWord(categoryId: string, exclude: string[] = []): string | null {
    const cat = categoryById(categoryId);
    if (!cat) return null;
    let used = this.eduUsed.get(categoryId);
    if (!used) this.eduUsed.set(categoryId, (used = new Set()));
    const all = [...new Set(cat.words.map(([w]) => w))].filter((w) => !exclude.includes(w));
    let free = all.filter((w) => !used!.has(w));
    if (!free.length) {
      used.clear();
      free = all;
    }
    return free[Math.floor(Math.random() * free.length)] ?? null;
  }

  private eduCancelNext(): void {
    this.eduNext?.job.cancel();
    this.eduNext = null;
    if (this.edu) this.edu = { ...this.edu, nextReady: false };
  }

  /** Start drawing the next word of the current topic in the background. */
  private eduPrepareNext(tries = 0): void {
    this.eduCancelNext();
    const categoryId = this.edu?.categoryId;
    if (!categoryId) return;
    const word = this.eduPickWord(categoryId);
    if (!word) return;
    // Mark it now so the word after it is a different one.
    this.eduUsed.get(categoryId)!.add(word);
    const job = new DrawingJob(word, this.settings.stages);
    const next = { word, job, categoryId };
    this.eduNext = next;
    job.onUpdate(() => {
      if (this.eduNext !== next) return;
      if (job.error) {
        // Couldn't be drawn: try another word of the same topic (twice at most).
        // Not when the service is down: every word would fail the same way.
        if (tries < 2 && job.errorKind !== "service") this.eduPrepareNext(tries + 1);
        else this.eduCancelNext();
        this.broadcast(this);
      } else if (job.readyCount > 0 && this.edu && !this.edu.nextReady) {
        this.edu = { ...this.edu, nextReady: true };
        this.broadcast(this);
      }
    });
  }

  /** Edu: choose grade / topic. A null topic goes back to the topic menu. */
  setEdu(grade: number, categoryId: string | null): void {
    if (!this.edu) return;
    if (this.engine && this.engine.phase !== "finished") return;
    const g = Math.min(8, Math.max(1, Math.round(Number(grade) || this.edu.grade)));
    const cat = categoryId ? categoryById(categoryId) : undefined;
    const nextCat = cat && g >= cat.grades[0] && g <= cat.grades[1] ? cat.id : null;
    if (this.engine) {
      this.engine.dispose();
      this.engine = null;
      this.phase = "lobby";
      this.log = [];
    }
    const changed = nextCat !== this.edu.categoryId;
    this.edu = { ...this.edu, grade: g, categoryId: nextCat };
    if (changed) {
      if (nextCat) this.eduPrepareNext();
      else this.eduCancelNext();
    }
    this.broadcast(this);
  }

  /**
   * Start drawing a picked word right away. If it turns out it can't be drawn while
   * we are still picking (the planner answers in ~2 s), the pick is taken back and
   * only that player is told to choose another word. Once the round has started the
   * round engine owns the job and swaps the word itself.
   */
  private startJob(p: Player, word: string): void {
    p.job?.cancel();
    const job = new DrawingJob(word, this.settings.stages);
    p.job = job;
    job.onUpdate(() => {
      if (p.job !== job || !job.error) return;
      p.job = null;
      p.pickedWord = null;
      if (this.match) this.match = { ...this.match, lockedIds: this.match.lockedIds.filter((id) => id !== p.id) };
      if (p.socketId) this.notify(p.socketId, "round:wordRejected", { word, reason: job.errorKind ?? "failed" });
      this.broadcast(this);
    });
  }

  get maxPlayers(): number {
    return this.mode === "party" ? 30 : this.mode === "edu" ? 1 : 2;
  }

  /* ------------------------------ match mode ------------------------------ */
  // Best-of series ported from tur-demo: Tur intro → word pick (timed) → rounds
  // (our round engine, same drawings as a duel) → curtain with score → next tur / match end.

  match: MatchPublic | null = null;
  private matchTimer: NodeJS.Timeout | null = null;

  private setMatchPhase(phase: MatchPublic["phase"], ms: number | null, then?: () => void) {
    if (!this.match) return;
    if (this.matchTimer) clearTimeout(this.matchTimer);
    const now = Date.now();
    this.match = { ...this.match, phase, phaseStartedAt: now, phaseEndsAt: ms === null ? null : now + ms };
    if (ms !== null && then) this.matchTimer = setTimeout(then, ms);
    this.broadcast(this);
  }

  startMatch(): void {
    if (this.mode !== "match" || this.players.size < 2) return;
    this.engine?.dispose();
    this.engine = null;
    for (const p of this.players.values()) {
      p.job?.cancel();
      p.job = null;
      p.pickedWord = null;
    }
    const wins = Object.fromEntries([...this.players.keys()].map((id) => [id, 0]));
    this.match = {
      phase: "turIntro",
      turNo: 0,
      wins,
      winsNeeded: this.settings.winsNeeded,
      maxTurs: this.settings.winsNeeded * 2 + 1,
      phaseStartedAt: Date.now(),
      phaseEndsAt: null,
      lockedIds: [],
      lastTur: null,
      matchWinnerId: null,
    };
    this.nextTur();
  }

  private nextTur(): void {
    if (!this.match) return;
    this.engine?.dispose();
    this.engine = null;
    this.match = { ...this.match, turNo: this.match.turNo + 1, lockedIds: [] };
    this.round = this.match.turNo;
    this.phase = "lobby";
    this.setMatchPhase("turIntro", TUR_INTRO_MS, () => {
      this.phase = "picking";
      this.setMatchPhase("wordPick", this.settings.pickSeconds * 1000, () => void this.beginTurRound());
    });
  }

  /** Match: lock (or change) a word during the pick phase. */
  lockWord(playerId: string, word: string): void {
    if (this.match?.phase !== "wordPick") return;
    const p = this.players.get(playerId);
    const w = word.trim().slice(0, 40);
    if (!p || !w) return;
    if (w !== p.pickedWord) {
      p.pickedWord = w;
      this.startJob(p, w);
    }
    const locked = new Set(this.match.lockedIds);
    locked.add(playerId);
    this.match = { ...this.match, lockedIds: [...locked] };
    this.broadcast(this);
    if ([...this.players.keys()].every((id) => locked.has(id))) void this.beginTurRound();
  }

  private async beginTurRound(): Promise<void> {
    if (!this.match || this.match.phase !== "wordPick") return;
    if (this.matchTimer) clearTimeout(this.matchTimer);
    this.match = { ...this.match, phase: "playing", phaseStartedAt: Date.now(), phaseEndsAt: null };
    // Anyone who didn't pick in time gets a suggested word.
    for (const p of this.players.values()) {
      if (p.pickedWord) continue;
      const [w] = await falApi.suggestWords(1).catch(() => ["kedi"]);
      p.pickedWord = w;
      this.startJob(p, w);
    }
    await this.startRound(true);
  }

  private onEngineChange(): void {
    const e = this.engine;
    if (this.edu && e?.phase === "finished" && this.eduCountedRound !== this.round) {
      this.eduCountedRound = this.round;
      const solved = e.publicBoards().some((b) => !!b.solvedBy);
      this.edu = { ...this.edu, solved: this.edu.solved + (solved ? 1 : 0) };
      this.eduPrepareNext();
    }
    if (this.match && this.match.phase === "playing" && e?.phase === "finished") {
      const winnerId = e.winnerIds[0] ?? null;
      const wins = { ...this.match.wins };
      if (winnerId) wins[winnerId] = (wins[winnerId] ?? 0) + 1;
      const solved = e.publicBoards().find((b) => b.solvedBy === winnerId);
      const lastTur = {
        turNo: this.match.turNo,
        winnerId,
        solvedOwnerId: solved && solved.ownerId !== "ai" ? solved.ownerId : null,
        step: solved?.revealedCount ?? 0,
      };
      const champ = Object.entries(wins).find(([, n]) => n >= this.match!.winsNeeded)?.[0] ?? null;
      const over = !!champ || this.match.turNo >= this.match.maxTurs;
      let matchWinnerId = champ;
      if (over && !champ) {
        const sorted = Object.entries(wins).sort((a, b) => b[1] - a[1]);
        matchWinnerId = sorted.length > 1 && sorted[0][1] > sorted[1][1] ? sorted[0][0] : null;
      }
      this.match = { ...this.match, wins, lastTur, matchWinnerId: over ? matchWinnerId : null };
      // Let players see the revealed drawings for a moment, then close the curtain.
      setTimeout(() => {
        if (!this.match || this.match.lastTur?.turNo !== lastTur.turNo) return;
        if (over) this.setMatchPhase("matchEnd", null);
        else this.setMatchPhase("turEnd", TUR_END_MS, () => this.nextTur());
      }, REVEAL_HOLD_MS);
    }
    this.broadcast(this);
  }

  addPlayer(name: string, socketId: string, existingId?: string, avatar?: string): Player | null {
    // Only a known character id is kept.
    const picked = typeof avatar === "string" && (AVATAR_IDS as readonly string[]).includes(avatar) ? avatar : null;
    const existing = existingId ? this.players.get(existingId) : undefined;
    if (existing) {
      existing.socketId = socketId;
      if (picked) existing.avatar = picked;
      return existing;
    }
    if (this.players.size >= this.maxPlayers) return null;
    const p: Player = { id: nanoid(10), name: name.slice(0, 24) || "Oyuncu", avatar: picked, socketId, score: 0, pickedWord: null, job: null };
    this.players.set(p.id, p);
    if (!this.hostId) this.hostId = p.id;
    return p;
  }

  /**
   * A player leaves for good. Their seat is freed and the host role moves on. A game
   * in progress can't go on without them, so the others are sent back to the lobby
   * with a short note. Returns true when the room is now empty.
   */
  removePlayer(playerId: string): boolean {
    const p = this.players.get(playerId);
    if (!p) return this.players.size === 0;
    p.job?.cancel();
    this.players.delete(playerId);
    if (this.edu) this.eduCancelNext();
    if (this.hostId === playerId) this.hostId = this.players.keys().next().value ?? "";
    const wasPlaying = !!this.engine || !!this.match;
    if (wasPlaying && this.mode !== "party") {
      this.engine?.dispose();
      this.engine = null;
      if (this.matchTimer) clearTimeout(this.matchTimer);
      this.match = null;
      this.phase = "lobby";
      for (const other of this.players.values()) {
        other.job?.cancel();
        other.job = null;
        other.pickedWord = null;
      }
    }
    this.log = [`${p.name} odadan ayrıldı.`];
    // Nobody left: stop drawing the next education word in the background.
    if (this.players.size === 0) this.eduCancelNext();
    this.broadcast(this);
    return this.players.size === 0;
  }

  disconnect(socketId: string): void {
    for (const p of this.players.values()) if (p.socketId === socketId) p.socketId = null;
  }

  pickWord(playerId: string, word: string): void {
    if (this.mode === "match") return this.lockWord(playerId, word);
    const p = this.players.get(playerId);
    if (!p || (this.phase !== "lobby" && this.phase !== "picking")) return;
    const w = word.trim().slice(0, 40) || null;
    if (w === p.pickedWord) return;
    p.pickedWord = w;
    // Start drawing right away so the chain is (mostly) ready when the round starts.
    if (w) this.startJob(p, w);
    else {
      p.job?.cancel();
      p.job = null;
    }
    this.phase = "picking";
    this.broadcast(this);
  }

  /** Host changes settings in the lobby. Restarts pre-drawn words if the step count changed. */
  updateSettings(patch: Partial<GameSettings>): void {
    if (this.engine && this.engine.phase !== "finished") return;
    if (this.match && this.match.phase !== "matchEnd") return; // a series is being played
    const next = sanitizeSettings(patch, this.settings);
    const stagesChanged = next.stages !== this.settings.stages;
    this.settings = next;
    // "Seri" in a duel room: a single round, or a BO3 / BO5 series (the match flow).
    if (this.mode === "duel" || this.mode === "match") {
      const mode: GameMode = next.winsNeeded > 1 ? "match" : "duel";
      if (mode !== this.mode) {
        this.mode = mode;
        this.match = null;
        this.phase = "lobby";
        // Words are picked differently in the two flows, so start clean.
        for (const p of this.players.values()) {
          p.job?.cancel();
          p.job = null;
          p.pickedWord = null;
        }
      }
    }
    if (stagesChanged && this.edu?.categoryId) this.eduPrepareNext();
    if (stagesChanged) {
      for (const p of this.players.values()) {
        if (!p.pickedWord) continue;
        this.startJob(p, p.pickedWord);
      }
    }
    this.broadcast(this);
  }

  canStart(): boolean {
    const ps = [...this.players.values()];
    if (this.mode === "match") return ps.length === 2;
    if (this.mode === "duel") return ps.length === 2 && ps.every((p) => p.pickedWord);
    if (this.mode === "edu") return ps.length >= 1 && !!this.edu?.categoryId;
    return ps.length >= 1;
  }

  async startRound(fromMatch = false): Promise<void> {
    if (this.mode === "match" && !fromMatch) return this.startMatch();
    if (!this.canStart() || (this.engine && this.engine.phase !== "finished")) return;
    this.engine?.dispose();
    this.round++;
    // Messages of an earlier round (e.g. a word that could not be drawn) don't follow into this one.
    this.log = [];
    const ps = [...this.players.values()];

    let specs: BoardSpec[];
    if (this.mode === "edu") {
      const categoryId = this.edu!.categoryId!;
      let next = this.eduNext && this.eduNext.categoryId === categoryId && !this.eduNext.job.error ? this.eduNext : null;
      this.eduNext = null;
      if (!next) {
        const word = this.eduPickWord(categoryId) ?? "kedi";
        this.eduUsed.get(categoryId)?.add(word);
        next = { word, job: new DrawingJob(word, this.settings.stages), categoryId };
      }
      const spares = (categoryById(categoryId)?.words ?? []).map(([w]) => w).filter((w) => w !== next.word);
      spares.sort(() => Math.random() - 0.5);
      specs = [
        { ownerId: "ai", word: next.word, guesserIds: ps.map((p) => p.id), job: next.job, lenient: true, replacementWords: spares.slice(0, 3) },
      ];
      this.edu = { ...this.edu!, played: this.edu!.played + 1, nextReady: false };
    } else if (this.mode !== "party") {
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
      this.mode === "party" || this.mode === "edu" ? "party" : "duel",
      specs,
      {
      onChange: () => this.onEngineChange(),
      onLog: (line) => this.pushLog(line),
      onScore: (pid, pts) => {
        const p = this.players.get(pid);
        if (p) p.score += pts;
      },
      onWordReplaced: (ownerId, word, reason) => {
        const owner = this.players.get(ownerId);
        if (owner?.socketId) this.notify(owner.socketId, "round:wordReplaced", { word, reason });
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
        avatar: p.avatar,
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
      match: this.match ?? undefined,
      edu: this.edu ?? undefined,
      serverNow: Date.now(),
    };
  }
}

export class RoomManager {
  private rooms = new Map<string, Room>();

  constructor(
    private readonly broadcast: (room: Room) => void,
    private readonly notify: Notify = () => {},
  ) {}

  create(mode: GameMode): Room {
    const room = new Room(mode, this.broadcast, this.notify);
    if (mode === "match" && room.settings.winsNeeded < 2) room.settings = { ...room.settings, winsNeeded: 2 };
    this.rooms.set(room.code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  /** Forget an empty room. */
  remove(code: string): void {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return;
    room.engine?.dispose();
    room.setEdu(room.edu?.grade ?? 1, null);
    this.rooms.delete(room.code);
  }

  all(): Room[] {
    return [...this.rooms.values()];
  }
}
