/** Bir kelimenin round round üretilen görselleri. Kelime kilitlendiği an başlar. */
export interface DrawingJob {
  /** i. round'un (0 tabanlı) görsel URL'si; hazır olunca resolve olur */
  stage(i: number): Promise<string>;
  isReady(i: number): boolean;
  /** Kalan adımları durdurur (kelime değişti, tur bitti...) */
  cancel(): void;
}

export interface AiService {
  readonly name: string;
  startDrawing(word: string, rounds: number): DrawingJob;
  /** Tahminin gizli kelimeye anlamsal yakınlığı, 0-100 */
  rateGuess(word: string, guess: string): Promise<number>;
  /** Kelimeyi söylemeyen kısa Türkçe ipucu (kelime kilitlenince önceden üretilir) */
  makeHint(word: string): Promise<string>;
  /** Metni Türkçe seslendirir; ses URL'si (mock'ta null) */
  speak(text: string): Promise<string | null>;
  /** Büyüteç jokeri: mevcut çizime kelimeyi ele veren bir detayın yakın planını ekler */
  zoom(imageUrl: string, word: string): Promise<string>;
  /** Görseli kısa bir videoya çevirir; video URL'si (mock'ta null) */
  animate(imageUrl: string): Promise<string | null>;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve(v: T): void;
  reject(e: unknown): void;
  settled: boolean;
}

function deferred<T>(): Deferred<T> {
  const d = { settled: false } as Deferred<T>;
  d.promise = new Promise<T>((res, rej) => {
    d.resolve = (v) => ((d.settled = true), res(v));
    d.reject = (e) => ((d.settled = true), rej(e));
  });
  d.promise.catch(() => {}); // dinleyen yoksa process çökmesin
  return d;
}

export class CancelledError extends Error {
  constructor() {
    super("cancelled");
  }
}

/**
 * Sıralı zincir: her adım bir öncekinin çıktısını alır ve hiç beklemeden bir sonrakine geçer
 * (gösterilen round'u beklemez). Bir adım bir kez yeniden denenir, yine olmazsa kalan adımlar hata verir.
 */
export function chainJob(rounds: number, step: (i: number, prev: string | null) => Promise<string>): DrawingJob {
  const stages = Array.from({ length: rounds }, () => deferred<string>());
  let cancelled = false;

  (async () => {
    let prev: string | null = null;
    for (let i = 0; i < rounds; i++) {
      if (cancelled) throw new CancelledError();
      let url: string;
      try {
        url = await step(i, prev);
      } catch (err) {
        if (cancelled) throw new CancelledError();
        console.warn(`[drawing] round ${i + 1} başarısız, yeniden deneniyor:`, (err as Error).message);
        url = await step(i, prev);
      }
      stages[i].resolve(url);
      prev = url;
    }
  })().catch((err) => {
    for (const s of stages) if (!s.settled) s.reject(err);
  });

  return {
    stage: (i) => stages[i].promise,
    isReady: (i) => stages[i]?.settled === true,
    cancel() {
      cancelled = true;
    },
  };
}

/**
 * Paralel iş: her round'un görseli bağımsız bir fonksiyonla üretilir (ör. "geri sadeleştirme"
 * stratejisinde önce final sahne, sonra diğerleri ondan paralel türetilir).
 */
export function parallelJob(rounds: number, produce: (i: number, isCancelled: () => boolean) => Promise<string>): DrawingJob {
  const stages = Array.from({ length: rounds }, () => deferred<string>());
  let cancelled = false;
  stages.forEach((s, i) => {
    produce(i, () => cancelled).then(s.resolve, s.reject);
  });
  return {
    stage: (i) => stages[i].promise,
    isReady: (i) => stages[i]?.settled === true,
    cancel() {
      cancelled = true;
    },
  };
}
