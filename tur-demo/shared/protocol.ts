/**
 * İstemci ↔ sunucu sözleşmesi. Sunucu otoriterdir: zamanlayıcılar, kelimeler,
 * skor ve görseller sunucuda tutulur; istemci yalnızca RoomState'i çizer.
 *
 * Hiyerarşi: Maç (BO3) → Tur (her oyuncu bir kelime) → Round (detay seviyesi)
 */

export type Phase =
  | "lobby" // oyuncular katılıyor, host ayarları yapıyor
  | "turIntro" // ortada "Tur N", oyuncular ve skor
  | "wordPick" // "Kelimeni Seç" + azalan kırmızı çubuk
  | "roundIntro" // ortada "Round N" + hazırlık çubuğu
  | "drawing" // görseller bekleniyor (kalem animasyonu), hepsi gelince aynı anda açılır
  | "guessing" // görseller açık, çubuk sarı→kırmızı, chat'e tahmin
  | "turEnd" // perdeler kapanır, "Tur N Bitti", skor
  | "matchEnd"; // maç sonu

export type Temperature = "freezing" | "cold" | "warm" | "hot" | "burning";

/** Maç boyunca her oyuncunun her jokeri 1 kez */
export type JokerKind = "zoom" | "audio" | "animate";
export const JOKERS: JokerKind[] = ["zoom", "audio", "animate"];

/** Joker sonucu yalnızca kullanan oyuncuya gider */
export interface JokerResult {
  kind: JokerKind;
  /** Hangi oyuncunun kelimesi/paneli için */
  ownerId: string;
  turNo: number;
  /** zoom: yalnızca bu oyuncu için çizilen büyüteçli detay görseli */
  imageUrl?: string;
  /** audio: ipucu metni ve sesi */
  hintText?: string;
  audioUrl?: string | null;
  /** animate: hazırlanıyor (pending) ya da hazır video */
  pending?: boolean;
  videoUrl?: string | null;
  error?: string;
}

export interface RoomSettings {
  /** Tahmin süresi (sn), her round için */
  guessSeconds: number;
  /** Kelime seçme süresi (sn) */
  pickSeconds: number;
  /** Bir turdaki round sayısı (detay merdiveni basamakları) */
  roundsPerTur: number;
  /** Maçı kazanmak için gereken tur sayısı (BO3 → 2) */
  winsNeeded: number;
  /** Beraberliklerle maç sonsuza uzamasın diye üst sınır */
  maxTurs: number;
}

export const DEFAULT_SETTINGS: RoomSettings = {
  guessSeconds: 10,
  pickSeconds: 30,
  roundsPerTur: 5,
  winsNeeded: 2,
  maxTurs: 5,
};

export const SETTING_LIMITS: Record<keyof RoomSettings, [min: number, max: number]> = {
  guessSeconds: [1, 60],
  pickSeconds: [1, 120],
  roundsPerTur: [1, 5],
  winsNeeded: [1, 5],
  maxTurs: [1, 15],
};

export interface PlayerPublic {
  id: string;
  name: string;
  /** Profil rengi (avatar arka planı) */
  color: string;
  isHost: boolean;
  connected: boolean;
  /** Kazanılan tur sayısı */
  wins: number;
  /** Bu maçta kalan jokerler */
  jokersLeft: JokerKind[];
}

/** Bir oyuncunun kelimesine ait panel (2 kişide ekran ikiye bölünür). */
export interface PanelPublic {
  ownerId: string;
  /** Şu an görünür olan görsel (guessing ve sonrasında), yoksa null */
  imageUrl: string | null;
  /** Bu round'un görseli sunucuda hazır mı (kalem animasyonunu bitirmek için ipucu) */
  stageReady: boolean;
  /** Round intro ve çizim sırasında: bu round'un hazır görseli, tarayıcı önceden indirsin diye */
  preloadUrl: string | null;
  /** Tur sonunda açıklanan kelime */
  revealedWord: string | null;
}

export interface ChatMessage {
  id: string;
  at: number;
  kind: "guess" | "correct" | "system";
  playerId: string | null;
  text: string;
  /** Yalnızca tahmin edenin kendisine gönderilir */
  temperature?: Temperature;
}

export interface TurResult {
  turNo: number;
  /** Turu kazanan; kimse bilemediyse null (berabere) */
  winnerId: string | null;
  /** Bilinen kelimenin sahibi */
  solvedOwnerId: string | null;
  roundNo: number;
}

export interface RoomState {
  code: string;
  phase: Phase;
  settings: RoomSettings;
  players: PlayerPublic[];
  turNo: number;
  roundNo: number;
  /** Mevcut fazın başladığı ve bittiği an (sunucu saati, ms). Bitişi olmayan fazlarda null */
  phaseStartedAt: number;
  phaseEndsAt: number | null;
  /** wordPick'te kelimesini kilitleyenler */
  lockedPlayerIds: string[];
  panels: PanelPublic[];
  lastTur: TurResult | null;
  matchWinnerId: string | null;
  /** Sunucunun şu anki saati; istemci saat farkını düzeltmek için kullanır */
  serverNow: number;
}

export interface JoinPayload {
  code: string;
  name: string;
  /** Yeniden bağlanırken önceki oyuncu kimliği */
  playerId?: string;
}

export type Ack<T = {}> = (res: ({ ok: true } & T) | { ok: false; error: string }) => void;

export interface ClientToServer {
  "room:create": (p: { name: string; playerId?: string }, ack: Ack<{ code: string; playerId: string }>) => void;
  "room:join": (p: JoinPayload, ack: Ack<{ playerId: string }>) => void;
  "room:settings": (p: Partial<RoomSettings>, ack?: Ack) => void;
  "match:start": (ack?: Ack) => void;
  "match:rematch": (ack?: Ack) => void;
  "word:lock": (p: { word: string }, ack?: Ack) => void;
  "word:unlock": (ack?: Ack) => void;
  "guess:send": (p: { text: string }, ack?: Ack) => void;
  /** Bu round'un bütün görselleri tarayıcıda indi */
  "stage:loaded": (p: { turNo: number; roundNo: number }) => void;
  "joker:use": (p: { kind: JokerKind; ownerId?: string }, ack?: Ack) => void;
}

export interface ServerToClient {
  "room:state": (s: RoomState) => void;
  "chat:message": (m: ChatMessage) => void;
  "chat:history": (m: ChatMessage[]) => void;
  /** Yalnızca o oyuncuya: kendi kilitli kelimesi (yeniden bağlanınca da gelir) */
  "word:mine": (p: { word: string | null }) => void;
  "joker:result": (r: JokerResult) => void;
}

/** Detay Merdiveni basamaklarının adları */
export const LEVEL_NAMES = ["Çizgi", "Gölge", "Ortam", "Renk", "İşaret"] as const;

/** Round sayısı 5'ten azsa hangi basamakların kullanılacağı */
export const LEVELS: Record<number, number[]> = { 1: [3], 2: [0, 3], 3: [0, 2, 3], 4: [0, 1, 2, 3], 5: [0, 1, 2, 3, 4] };

export function levelName(roundNo: number, roundsPerTur: number): string {
  const lv = (LEVELS[roundsPerTur] ?? LEVELS[5])[roundNo - 1];
  return lv === undefined ? "" : LEVEL_NAMES[lv];
}
