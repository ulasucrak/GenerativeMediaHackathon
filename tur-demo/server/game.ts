/**
 * Oda ve oyun durum makinesi (sunucu otoriter).
 *
 * lobby → turIntro → wordPick → [roundIntro → drawing → guessing]×N → turEnd → (turIntro | matchEnd)
 *
 * Her faz geçişi `epoch`'u artırır; geç gelen async sonuçlar (görsel, sıcaklık) eski epoch'a
 * aitse yok sayılır.
 */
import { randomUUID } from "node:crypto";
import {
  DEFAULT_SETTINGS,
  JOKERS,
  SETTING_LIMITS,
  type ChatMessage,
  type JokerKind,
  type JokerResult,
  type PanelPublic,
  type Phase,
  type PlayerPublic,
  type RoomSettings,
  type RoomState,
  type TurResult,
} from "../shared/protocol.ts";
import type { AiService, DrawingJob } from "./ai/types.ts";
import { isCorrect, randomFallbackWord, scoreToTemperature, validateWord } from "./words.ts";

const SCALE = Number(process.env.TIMING_SCALE ?? 1);
export const TIMING = {
  turIntro: 3000 * SCALE,
  roundIntro: 2500 * SCALE,
  turEnd: 6000 * SCALE,
  /** Son oyuncu kilitledikten sonra kilit animasyonu görünsün diye kısa bekleme */
  afterAllLocked: 800 * SCALE,
  /** Görseller hazır olduktan sonra tarayıcıların indirmesi için en fazla bu kadar beklenir */
  preloadWait: 4000 * SCALE,
  /** Bir round'un görseli bu sürede gelmezse round önceki görselle oynanır */
  drawingTimeout: 90_000,
  lobbyGrace: 15_000,
};

const MAX_PLAYERS = 8;
const COLORS = ["#ff5c5c", "#4d8dff", "#2fbf71", "#ffb020", "#a66bff", "#ff6bc1", "#16c2c2", "#8a8a8a"];
const GUESS_COOLDOWN_MS = 350;

export interface Broadcaster {
  state(state: RoomState): void;
  chat(msg: ChatMessage, onlyTo?: string): void;
  mine(playerId: string, word: string | null): void;
  joker(playerId: string, result: JokerResult): void;
}

interface Player {
  id: string;
  name: string;
  color: string;
  wins: number;
  sockets: Set<string>;
  joinedAt: number;
  lastGuessAt: number;
  jokersLeft: Set<JokerKind>;
}

interface Lock {
  word: string;
  job: DrawingJob;
  /** Sesli ipucu metni, kilitte önceden üretilir */
  hint: Promise<string>;
}

interface Panel extends Lock {
  ownerId: string;
  imageUrl: string | null;
  /** Hazır olan round görselleri (indeks = round - 1) */
  stageUrls: (string | undefined)[];
}

interface StoredMessage extends ChatMessage {
  /** Sıcaklık yalnızca bu oyuncuya gösterilir */
  privateTo?: string;
}

export class GameError extends Error {}

export class Room {
  readonly code: string;
  hostId = "";
  settings: RoomSettings = { ...DEFAULT_SETTINGS };
  phase: Phase = "lobby";
  turNo = 0;
  roundNo = 0;
  lastActivity = Date.now();

  private players = new Map<string, Player>();
  /** Turun başında kilitlenen oyuncu listesi (sonradan katılan oynamaz) */
  private turPlayers: string[] = [];
  private locks = new Map<string, Lock>();
  private panels: Panel[] = [];
  private phaseStartedAt = Date.now();
  private phaseEndsAt: number | null = null;
  private timer: NodeJS.Timeout | null = null;
  private epoch = 0;
  private lastTur: TurResult | null = null;
  private matchWinnerId: string | null = null;
  private chat: StoredMessage[] = [];

  constructor(
    code: string,
    private ai: AiService,
    private out: Broadcaster,
  ) {
    this.code = code;
  }

  /* ------------------------------ oyuncular ------------------------------ */

  /** Yeni oyuncu ekler ya da var olanı (playerId ile) yeniden bağlar. */
  join(name: string, playerId?: string): Player {
    this.lastActivity = Date.now();
    const existing = playerId ? this.players.get(playerId) : undefined;
    if (existing) {
      const n = cleanName(name);
      if (n) existing.name = n;
      return existing;
    }
    if (this.phase !== "lobby" && this.phase !== "matchEnd") throw new GameError("Maç devam ediyor, bitince katılabilirsin");
    if (this.players.size >= MAX_PLAYERS) throw new GameError("Oda dolu");
    const n = cleanName(name);
    if (!n) throw new GameError("İsim gerekli");
    const used = new Set([...this.players.values()].map((p) => p.color));
    const player: Player = {
      id: playerId && /^[\w-]{8,64}$/.test(playerId) ? playerId : randomUUID(),
      name: n,
      color: COLORS.find((c) => !used.has(c)) ?? COLORS[this.players.size % COLORS.length],
      wins: 0,
      sockets: new Set(),
      joinedAt: Date.now(),
      lastGuessAt: 0,
      jokersLeft: new Set(JOKERS),
    };
    this.players.set(player.id, player);
    if (!this.hostId) this.hostId = player.id;
    this.systemMessage(`${player.name} odaya katıldı`);
    this.broadcast();
    return player;
  }

  attachSocket(playerId: string, socketId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.sockets.add(socketId);
    this.broadcast();
  }

  detachSocket(playerId: string, socketId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.sockets.delete(socketId);
    if (p.sockets.size > 0) return;
    this.broadcast();
    // Lobide uzun süre dönmeyen oyuncuyu çıkar (sayfa yenilemesine izin vererek)
    setTimeout(() => {
      if (p.sockets.size === 0 && this.phase === "lobby" && this.players.get(p.id) === p) {
        this.players.delete(p.id);
        this.systemMessage(`${p.name} ayrıldı`);
        if (this.hostId === p.id) this.hostId = this.connectedPlayers()[0]?.id ?? [...this.players.keys()][0] ?? "";
        this.broadcast();
      }
    }, TIMING.lobbyGrace).unref();
  }

  isEmpty(): boolean {
    return [...this.players.values()].every((p) => p.sockets.size === 0);
  }

  private connectedPlayers(): Player[] {
    return [...this.players.values()].filter((p) => p.sockets.size > 0);
  }

  /* ------------------------------- ayarlar ------------------------------- */

  updateSettings(playerId: string, patch: Partial<RoomSettings>): void {
    this.requireHost(playerId);
    if (this.phase !== "lobby" && this.phase !== "matchEnd") throw new GameError("Ayarlar yalnızca lobide değişir");
    for (const key of Object.keys(SETTING_LIMITS) as (keyof RoomSettings)[]) {
      const v = patch[key];
      if (typeof v !== "number" || !Number.isFinite(v)) continue;
      const [min, max] = SETTING_LIMITS[key];
      this.settings[key] = Math.round(Math.min(max, Math.max(min, v)));
    }
    this.broadcast();
  }

  /* -------------------------------- maç ---------------------------------- */

  startMatch(playerId: string): void {
    this.requireHost(playerId);
    if (this.phase !== "lobby" && this.phase !== "matchEnd") throw new GameError("Maç zaten sürüyor");
    if (this.connectedPlayers().length < 2) throw new GameError("En az 2 oyuncu gerekli");
    for (const p of this.players.values()) {
      p.wins = 0;
      p.jokersLeft = new Set(JOKERS);
    }
    this.turNo = 0;
    this.lastTur = null;
    this.matchWinnerId = null;
    this.startTur();
  }

  private startTur(): void {
    this.cancelJobs();
    this.turNo++;
    this.roundNo = 0;
    this.locks.clear();
    this.panels = [];
    this.turPlayers = [...this.players.values()].sort((a, b) => a.joinedAt - b.joinedAt).map((p) => p.id);
    for (const id of this.turPlayers) this.out.mine(id, null);
    this.systemMessage(`Tur ${this.turNo} başladı`);
    this.setPhase("turIntro", TIMING.turIntro, () => this.enterWordPick());
  }

  private enterWordPick(): void {
    this.setPhase("wordPick", this.settings.pickSeconds * 1000, () => {
      // Süre doldu: seçmeyenlere rastgele kelime
      const taken = [...this.locks.values()].map((l) => l.word);
      for (const id of this.turPlayers) {
        if (this.locks.has(id)) continue;
        const word = randomFallbackWord(taken);
        taken.push(word);
        this.lockInternal(id, word);
        this.systemMessage(`${this.nameOf(id)} süresinde seçemedi, rastgele kelime verildi`);
      }
      this.startRounds();
    });
  }

  lockWord(playerId: string, raw: string): void {
    if (this.phase !== "wordPick") throw new GameError("Şu an kelime seçilmiyor");
    if (!this.turPlayers.includes(playerId)) throw new GameError("Bu turda oyuncu değilsin");
    const v = validateWord(raw);
    if (!v.ok) throw new GameError(v.error);
    this.locks.get(playerId)?.job.cancel();
    this.lockInternal(playerId, v.word);
    this.broadcast();
    if (this.turPlayers.every((id) => this.locks.has(id))) {
      // Herkes kilitledi: kısa bir an sonra round'lara geç
      const ep = ++this.epoch;
      this.clearTimer();
      this.phaseEndsAt = Date.now() + TIMING.afterAllLocked;
      this.broadcast();
      this.timer = setTimeout(() => ep === this.epoch && this.startRounds(), TIMING.afterAllLocked);
    }
  }

  unlockWord(playerId: string): void {
    if (this.phase !== "wordPick") throw new GameError("Şu an kelime seçilmiyor");
    const lock = this.locks.get(playerId);
    if (!lock) return;
    lock.job.cancel();
    this.locks.delete(playerId);
    this.out.mine(playerId, null);
    this.broadcast();
  }

  /** Kelime kilitlenir kilitlenmez çizim zinciri başlar (round'ları beklemez). */
  private lockInternal(playerId: string, word: string): void {
    const job = this.ai.startDrawing(word, this.settings.roundsPerTur);
    const hint = this.ai.makeHint(word);
    hint.catch(() => {});
    this.locks.set(playerId, { word, job, hint });
    this.out.mine(playerId, word);
  }

  private startRounds(): void {
    this.panels = this.turPlayers
      .filter((id) => this.locks.has(id))
      .map((id) => {
        return { ownerId: id, ...this.locks.get(id)!, imageUrl: null, stageUrls: [] as (string | undefined)[] };
      });
    // Görseller hazır oldukça kaydet; o anki round'unsa tarayıcılar önceden indirsin diye yayınla
    const tur = this.turNo;
    for (const panel of this.panels) {
      for (let i = 0; i < this.settings.roundsPerTur; i++) {
        panel.job.stage(i).then(
          (url) => {
            panel.stageUrls[i] = url;
            if (tur === this.turNo && i === this.roundNo - 1 && (this.phase === "roundIntro" || this.phase === "drawing")) this.broadcast();
          },
          () => {},
        );
      }
    }
    this.nextRound();
  }

  /** Bu round'un görsellerini indirdiğini bildiren oyuncular */
  private stageAcks = new Set<string>();
  private onStageAck: (() => void) | null = null;

  stageLoaded(playerId: string, turNo: number, roundNo: number): void {
    if (turNo !== this.turNo || roundNo !== this.roundNo) return;
    this.stageAcks.add(playerId);
    this.onStageAck?.();
  }

  private nextRound(): void {
    this.roundNo++;
    this.stageAcks.clear();
    this.onStageAck = null;
    this.setPhase("roundIntro", TIMING.roundIntro, () => this.enterDrawing());
  }

  private enterDrawing(): void {
    const ep = this.setPhase("drawing", null);
    const i = this.roundNo - 1;
    const results: (string | null)[] = this.panels.map(() => null);
    const waits = this.panels.map((panel, k) =>
      panel.job.stage(i).then(
        (url) => {
          results[k] = url;
        },
        (err) => console.warn(`[room ${this.code}] round ${this.roundNo} çizimi başarısız:`, err?.message ?? err),
      ),
    );
    const timeout = new Promise<void>((r) => setTimeout(r, TIMING.drawingTimeout).unref());
    Promise.race([Promise.all(waits), timeout]).then(() => {
      if (ep !== this.epoch) return;
      // Hepsi aynı anda açılır; gelmeyen/başarısız olan panel önceki görselinde kalır.
      // Önce bağlı oyuncuların tarayıcıları görselleri indirsin (en fazla preloadWait).
      const reveal = () => {
        if (ep !== this.epoch) return;
        this.onStageAck = null;
        this.panels.forEach((panel, k) => {
          if (results[k]) panel.imageUrl = results[k];
        });
        this.enterGuessing();
      };
      const everyoneLoaded = () =>
        this.turPlayers.every((id) => this.stageAcks.has(id) || (this.players.get(id)?.sockets.size ?? 0) === 0);
      if (everyoneLoaded()) return reveal();
      this.onStageAck = () => everyoneLoaded() && reveal();
      setTimeout(reveal, TIMING.preloadWait).unref();
      this.broadcast();
    });
  }

  private enterGuessing(): void {
    this.setPhase("guessing", this.settings.guessSeconds * 1000, () => {
      if (this.roundNo < this.settings.roundsPerTur) this.nextRound();
      else this.endTur(null, null);
    });
  }

  guess(playerId: string, raw: string): void {
    if (this.phase !== "guessing") throw new GameError("Şu an tahmin zamanı değil");
    if (!this.turPlayers.includes(playerId)) throw new GameError("Bu turda oyuncu değilsin");
    const player = this.players.get(playerId)!;
    const now = Date.now();
    if (now - player.lastGuessAt < GUESS_COOLDOWN_MS) throw new GameError("Biraz yavaş");
    player.lastGuessAt = now;
    const text = raw.replace(/\s+/g, " ").trim().slice(0, 40);
    if (!text) return;

    const targets = this.panels.filter((p) => p.ownerId !== playerId);
    const hit = targets.find((p) => isCorrect(p.word, text));
    if (hit) {
      this.pushChat({ kind: "correct", playerId, text: `${player.name} bildi!` });
      this.endTur(playerId, hit.ownerId);
      return;
    }

    const msg = this.pushChat({ kind: "guess", playerId, text });
    // Sıcak/soğuk: tahmin edene özel, async gelir ve aynı mesajı günceller
    const tur = this.turNo;
    Promise.all(targets.map((t) => this.ai.rateGuess(t.word, text).catch(() => 0))).then((scores) => {
      if (tur !== this.turNo) return;
      msg.temperature = scoreToTemperature(Math.max(0, ...scores));
      msg.privateTo = playerId;
      this.out.chat(msg, playerId);
    });
  }

  /* ------------------------------- jokerler ------------------------------- */

  useJoker(playerId: string, kind: JokerKind, ownerId?: string): void {
    if (!["roundIntro", "drawing", "guessing"].includes(this.phase)) throw new GameError("Jokerler round sırasında kullanılır");
    if (!this.turPlayers.includes(playerId)) throw new GameError("Bu turda oyuncu değilsin");
    const player = this.players.get(playerId)!;
    if (!player.jokersLeft.has(kind)) throw new GameError("Bu jokeri bu maçta zaten kullandın");
    const targets = this.panels.filter((p) => p.ownerId !== playerId);
    const panel = targets.find((p) => p.ownerId === ownerId) ?? targets[0];
    if (!panel) throw new GameError("Tahmin edilecek kelime yok");
    if ((kind === "animate" || kind === "zoom") && !panel.imageUrl) throw new GameError("Önce bir görsel açılmalı");

    const tur = this.turNo;
    const send = (r: Omit<JokerResult, "kind" | "ownerId" | "turNo">) => {
      if (tur === this.turNo) this.out.joker(playerId, { kind, ownerId: panel.ownerId, turNo: tur, ...r });
    };
    const fail = (err: unknown) => {
      console.warn(`[room ${this.code}] ${kind} jokeri başarısız:`, (err as Error)?.message ?? err);
      send({ error: "Joker şu an çalışmadı, tekrar deneyebilirsin" });
      player.jokersLeft.add(kind); // hak geri verilir
      this.broadcast();
    };

    if (kind === "zoom") {
      player.jokersLeft.delete(kind);
      send({ pending: true });
      this.ai.zoom(panel.imageUrl!, panel.word).then((imageUrl) => send({ imageUrl }), fail);
    } else if (kind === "audio") {
      player.jokersLeft.delete(kind);
      panel.hint
        .then(async (hintText) => send({ hintText, audioUrl: await this.ai.speak(hintText) }))
        .catch(fail);
    } else {
      player.jokersLeft.delete(kind);
      send({ pending: true });
      this.ai
        .animate(panel.imageUrl!)
        .then((videoUrl) => send({ videoUrl, error: videoUrl ? undefined : "Canlandırma mock modda çalışmaz" }))
        .catch(fail);
    }
    this.systemMessage(`${player.name} ${JOKER_LABEL[kind]} jokerini kullandı`);
    this.broadcast();
  }

  private endTur(winnerId: string | null, solvedOwnerId: string | null): void {
    this.cancelJobs();
    if (winnerId) this.players.get(winnerId)!.wins++;
    this.lastTur = { turNo: this.turNo, winnerId, solvedOwnerId, roundNo: this.roundNo };
    this.systemMessage(
      winnerId ? `Tur ${this.turNo} bitti: ${this.nameOf(winnerId)} kazandı` : `Tur ${this.turNo} bitti: kimse bilemedi, berabere`,
    );
    this.setPhase("turEnd", TIMING.turEnd, () => {
      const ranked = [...this.players.values()].sort((a, b) => b.wins - a.wins);
      const top = ranked[0];
      const decided = top && top.wins >= this.settings.winsNeeded;
      if (decided || this.turNo >= this.settings.maxTurs) {
        const tie = !decided && ranked.length > 1 && ranked[1].wins === top.wins;
        this.matchWinnerId = tie ? null : top?.id ?? null;
        this.systemMessage(this.matchWinnerId ? `Maçı ${this.nameOf(this.matchWinnerId)} kazandı!` : "Maç berabere bitti");
        this.setPhase("matchEnd", null);
      } else {
        this.startTur();
      }
    });
  }

  /* ------------------------------ yardımcılar ----------------------------- */

  private setPhase(phase: Phase, durationMs: number | null, onEnd?: () => void): number {
    this.clearTimer();
    const ep = ++this.epoch;
    this.phase = phase;
    this.phaseStartedAt = Date.now();
    this.phaseEndsAt = durationMs === null ? null : this.phaseStartedAt + durationMs;
    this.lastActivity = Date.now();
    if (durationMs !== null && onEnd) {
      this.timer = setTimeout(() => {
        if (ep === this.epoch) onEnd();
      }, durationMs);
    }
    this.broadcast();
    return ep;
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private cancelJobs(): void {
    for (const l of this.locks.values()) l.job.cancel();
    for (const p of this.panels) p.job.cancel();
  }

  dispose(): void {
    this.clearTimer();
    this.cancelJobs();
    this.epoch++;
  }

  private requireHost(playerId: string): void {
    if (playerId !== this.hostId) throw new GameError("Bunu yalnızca oda sahibi yapabilir");
  }

  private nameOf(id: string): string {
    return this.players.get(id)?.name ?? "?";
  }

  private pushChat(m: Omit<ChatMessage, "id" | "at">): StoredMessage {
    const msg: StoredMessage = { id: randomUUID(), at: Date.now(), ...m };
    this.chat.push(msg);
    if (this.chat.length > 100) this.chat.shift();
    this.out.chat(publicMessage(msg));
    return msg;
  }

  private systemMessage(text: string): void {
    this.pushChat({ kind: "system", playerId: null, text });
  }

  chatHistoryFor(playerId: string): ChatMessage[] {
    return this.chat.map((m) => (m.privateTo === playerId ? stripPrivate(m) : publicMessage(m)));
  }

  wordOf(playerId: string): string | null {
    return this.locks.get(playerId)?.word ?? null;
  }

  broadcast(): void {
    this.out.state(this.toState());
  }

  toState(): RoomState {
    const showImages = this.phase === "guessing" || this.phase === "turEnd" || this.phase === "matchEnd" || this.phase === "roundIntro" || this.phase === "drawing";
    const idx = this.roundNo - 1;
    const panels: PanelPublic[] = this.panels.map((p) => ({
      ownerId: p.ownerId,
      imageUrl: showImages ? p.imageUrl : null,
      stageReady: idx >= 0 && p.job.isReady(idx),
      preloadUrl: (this.phase === "roundIntro" || this.phase === "drawing") && idx >= 0 ? p.stageUrls[idx] ?? null : null,
      revealedWord: this.phase === "turEnd" || this.phase === "matchEnd" ? p.word : null,
    }));
    const players: PlayerPublic[] = [...this.players.values()]
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        isHost: p.id === this.hostId,
        connected: p.sockets.size > 0,
        wins: p.wins,
        jokersLeft: JOKERS.filter((j) => p.jokersLeft.has(j)),
      }));
    return {
      code: this.code,
      phase: this.phase,
      settings: { ...this.settings },
      players,
      turNo: this.turNo,
      roundNo: this.roundNo,
      phaseStartedAt: this.phaseStartedAt,
      phaseEndsAt: this.phaseEndsAt,
      lockedPlayerIds: this.phase === "wordPick" ? [...this.locks.keys()] : [],
      panels,
      lastTur: this.lastTur,
      matchWinnerId: this.matchWinnerId,
      serverNow: Date.now(),
    };
  }
}

const JOKER_LABEL: Record<JokerKind, string> = { zoom: "Büyüteç", audio: "Sesli ipucu", animate: "Canlandır" };

function cleanName(name: string): string {
  return (name ?? "").replace(/\s+/g, " ").trim().slice(0, 16);
}

function publicMessage(m: StoredMessage): ChatMessage {
  const { privateTo: _p, temperature: _t, ...rest } = m;
  return rest;
}

function stripPrivate(m: StoredMessage): ChatMessage {
  const { privateTo: _p, ...rest } = m;
  return rest;
}
