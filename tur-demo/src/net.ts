import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type {
  ChatMessage,
  ClientToServer,
  JokerKind,
  JokerResult,
  RoomSettings,
  RoomState,
  ServerToClient,
} from "../shared/protocol.ts";

export type GameSocket = Socket<ServerToClient, ClientToServer>;

let socket: GameSocket | null = null;
export function getSocket(): GameSocket {
  socket ??= io({ transports: ["websocket", "polling"] });
  return socket;
}

/* ------------------------------- kimlik -------------------------------- */
// Oyuncu kimliği sekme başına tutulur: aynı bilgisayarda iki sekme = iki oyuncu.

const safe = <T,>(fn: () => T, fallback: T): T => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

export const identity = {
  name: () => safe(() => localStorage.getItem("tur:name") ?? "", ""),
  setName: (n: string) => safe(() => localStorage.setItem("tur:name", n), undefined),
  playerId: (code: string) => safe(() => sessionStorage.getItem(`tur:pid:${code}`) ?? undefined, undefined),
  setPlayerId: (code: string, id: string) => safe(() => sessionStorage.setItem(`tur:pid:${code}`, id), undefined),
};

type AckRes<T> = ({ ok: true } & T) | { ok: false; error: string };

export function emitAck<T = {}>(fn: (s: GameSocket, ack: (r: AckRes<T>) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Sunucu yanıt vermedi")), 8000);
    fn(getSocket(), (r) => {
      clearTimeout(timer);
      if (r.ok) resolve(r);
      else reject(new Error(r.error));
    });
  });
}

/* ------------------------------ joker durumu ----------------------------- */

export interface JokerView {
  zoomUrl?: string;
  zoomPending?: boolean;
  hintText?: string;
  audioUrl?: string;
  videoUrl?: string;
  videoPending?: boolean;
}

/* ---------------------------- sesli ipucu (iOS) --------------------------- */
// iOS Safari, dokunuştan saniyeler sonra (sunucu cevabı gelince) çağrılan play()'i engeller.
// Bu yüzden tek bir <audio> öğesi joker'e dokunulduğu anda sessiz bir klip çalınarak "açılır",
// ses gelince aynı öğede çalınır.
const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";
let hintAudio: HTMLAudioElement | null = null;

/** Kullanıcı dokunuşunun içinde (senkron) çağrılmalı. */
export function primeHintAudio() {
  hintAudio ??= new Audio();
  hintAudio.src = SILENT_WAV;
  void hintAudio.play().catch(() => {});
}

export function playHintAudio(url: string): Promise<boolean> {
  hintAudio ??= new Audio();
  hintAudio.src = url;
  return hintAudio.play().then(
    () => true,
    () => false,
  );
}

/* -------------------------------- useGame -------------------------------- */

export function useGame(code: string) {
  const [state, setState] = useState<RoomState | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [myWord, setMyWord] = useState<string | null>(null);
  const [playerId, setPlayerId] = useState<string | undefined>(() => identity.playerId(code));
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  /** turNo → ownerId → joker sonuçları */
  const [jokers, setJokers] = useState<Record<string, JokerView>>({});
  const offset = useRef(0);

  const notify = useCallback((text: string) => setToast({ id: Date.now(), text }), []);

  const join = useCallback(
    async (name: string) => {
      setError(null);
      try {
        const res = await emitAck<{ playerId: string }>((s, ack) =>
          s.emit("room:join", { code, name, playerId: identity.playerId(code) }, ack),
        );
        identity.setPlayerId(code, res.playerId);
        identity.setName(name);
        setPlayerId(res.playerId);
        setJoined(true);
      } catch (err) {
        setError((err as Error).message);
        setJoined(false);
      }
    },
    [code],
  );

  useEffect(() => {
    const s = getSocket();
    const onState = (st: RoomState) => {
      offset.current = st.serverNow - Date.now();
      setState(st);
    };
    const onChat = (m: ChatMessage) =>
      setChat((prev) => {
        const i = prev.findIndex((x) => x.id === m.id);
        if (i === -1) return [...prev.slice(-150), m];
        const next = prev.slice();
        next[i] = { ...prev[i], ...m };
        return next;
      });
    const onHistory = (list: ChatMessage[]) => setChat(list);
    const onMine = ({ word }: { word: string | null }) => setMyWord(word);
    const onJoker = (r: JokerResult) => {
      const key = `${r.turNo}:${r.ownerId}`;
      if (r.error) notify(r.error);
      if (r.kind === "audio" && r.audioUrl)
        void playHintAudio(r.audioUrl).then((ok) => ok || notify("Sesi dinlemek için ipucu şeridine dokun"));
      setJokers((prev) => {
        const cur = { ...prev[key] };
        if (r.kind === "zoom") {
          // Görsel inene kadar "hazırlanıyor" kalsın, sonra küçük resim dolu açılsın
          cur.zoomPending = true;
          if (r.imageUrl) {
            const url = r.imageUrl;
            const img = new Image();
            img.onload = img.onerror = () =>
              setJokers((p) => ({ ...p, [key]: { ...p[key], zoomPending: false, zoomUrl: url } }));
            img.src = url;
          }
        } else if (r.kind === "audio" && r.hintText) {
          cur.hintText = r.hintText;
          if (r.audioUrl) cur.audioUrl = r.audioUrl;
        } else if (r.kind === "animate") {
          cur.videoPending = !!r.pending;
          if (r.videoUrl) cur.videoUrl = r.videoUrl;
        }
        return { ...prev, [key]: cur };
      });
    };
    // Yeniden bağlanınca odaya otomatik dön
    const onConnect = () => {
      const name = identity.name();
      if (identity.playerId(code) && name) void join(name);
    };
    s.on("room:state", onState);
    s.on("chat:message", onChat);
    s.on("chat:history", onHistory);
    s.on("word:mine", onMine);
    s.on("joker:result", onJoker);
    s.on("connect", onConnect);
    if (s.connected) onConnect();
    return () => {
      s.off("room:state", onState);
      s.off("chat:message", onChat);
      s.off("chat:history", onHistory);
      s.off("word:mine", onMine);
      s.off("joker:result", onJoker);
      s.off("connect", onConnect);
    };
  }, [code, join, notify]);

  const run = useCallback(
    async (fn: (s: GameSocket, ack: (r: AckRes<{}>) => void) => void) => {
      try {
        await emitAck(fn);
        return true;
      } catch (err) {
        notify((err as Error).message);
        return false;
      }
    },
    [notify],
  );

  const actions = {
    join,
    start: () => run((s, ack) => s.emit("match:start", ack)),
    rematch: () => run((s, ack) => s.emit("match:rematch", ack)),
    settings: (patch: Partial<RoomSettings>) => run((s, ack) => s.emit("room:settings", patch, ack)),
    lock: (word: string) => run((s, ack) => s.emit("word:lock", { word }, ack)),
    unlock: () => run((s, ack) => s.emit("word:unlock", ack)),
    guess: (text: string) => run((s, ack) => s.emit("guess:send", { text }, ack)),
    joker: (kind: JokerKind, ownerId?: string) => {
      if (kind === "audio") primeHintAudio();
      return run((s, ack) => s.emit("joker:use", { kind, ownerId }, ack));
    },
  };

  // Bu round'un görsellerini önceden indir; hepsi inince sunucuya haber ver (aynı anda açılsın diye)
  const ackedRound = useRef("");
  useEffect(() => {
    if (!state || (state.phase !== "roundIntro" && state.phase !== "drawing")) return;
    const urls = state.panels.map((p) => p.preloadUrl);
    const key = `${state.turNo}:${state.roundNo}`;
    if (urls.some((u) => !u) || ackedRound.current === key) return;
    let alive = true;
    Promise.all(
      urls.map(
        (u) =>
          new Promise<void>((resolve) => {
            const img = new Image();
            img.onload = img.onerror = () => resolve();
            img.src = u!;
          }),
      ),
    ).then(() => {
      if (!alive || ackedRound.current === key) return;
      ackedRound.current = key;
      getSocket().emit("stage:loaded", { turNo: state.turNo, roundNo: state.roundNo });
    });
    return () => {
      alive = false;
    };
  }, [state]);

  const serverNow = useCallback(() => Date.now() + offset.current, []);

  return { state, chat, myWord, playerId, joined, error, toast, jokers, actions, serverNow, notify };
}

/** Saniyede ~30 kez yeniden çizim için şimdiki zaman (sunucu saatine göre) */
export function useNow(serverNow: () => number, active = true): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let last = 0;
    const tick = (t: number) => {
      if (t - last > 33) {
        last = t;
        setNow(serverNow());
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [serverNow, active]);
  return now;
}

/** Fazın ilerlemesi 0→1 (bitişi olmayan fazlarda 0) */
export function phaseProgress(state: RoomState, now: number): number {
  if (!state.phaseEndsAt) return 0;
  const total = state.phaseEndsAt - state.phaseStartedAt;
  return total <= 0 ? 1 : Math.min(1, Math.max(0, (now - state.phaseStartedAt) / total));
}
