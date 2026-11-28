import type { Temperature } from "../shared/protocol.ts";

const TR_FOLD: Record<string, string> = { ı: "i", İ: "i", ğ: "g", ü: "u", ş: "s", ö: "o", ç: "c", â: "a", î: "i", û: "u" };

/** Tahmin karşılaştırması için: küçük harf, Türkçe karakterleri katla, noktalama sil, boşlukları sadeleştir. */
export function normalize(text: string): string {
  return text
    .toLocaleLowerCase("tr")
    .replace(/[ıİğüşöçâîû]/g, (c) => TR_FOLD[c] ?? c)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isCorrect(secret: string, guess: string): boolean {
  const a = normalize(secret);
  const b = normalize(guess);
  return a.length > 0 && (a === b || a.replace(/ /g, "") === b.replace(/ /g, ""));
}

/**
 * Harf kalıbı: harfler "_", kelime araları üç boşluk.
 * revealed: açılacak harflerin (boşluksuz) indeksleri.
 */
export function letterPattern(word: string, revealed: ReadonlySet<number> = new Set()): string {
  let i = 0;
  return word
    .trim()
    .split(/\s+/)
    .map((part) =>
      [...part]
        .map((ch) => {
          const out = revealed.has(i) ? ch.toLocaleUpperCase("tr") : "_";
          i++;
          return out;
        })
        .join(" "),
    )
    .join("   ");
}

/** Kilitlenebilir kelime mi? Döndürülen değer temizlenmiş kelime ya da hata mesajı. */
export function validateWord(raw: string): { ok: true; word: string } | { ok: false; error: string } {
  const word = raw.replace(/\s+/g, " ").trim();
  if (word.length < 2) return { ok: false, error: "Kelime en az 2 harf olmalı" };
  if (word.length > 24) return { ok: false, error: "Kelime en fazla 24 karakter olabilir" };
  if (!/^[\p{L} ]+$/u.test(word)) return { ok: false, error: "Yalnızca harf ve boşluk kullan" };
  if (word.split(" ").length > 3) return { ok: false, error: "En fazla 3 kelime" };
  return { ok: true, word: word.toLocaleLowerCase("tr") };
}

export function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** 0-100 puanı sıcaklık kademesine çevirir. */
export function scoreToTemperature(score: number): Temperature {
  if (score >= 85) return "burning";
  if (score >= 65) return "hot";
  if (score >= 40) return "warm";
  if (score >= 20) return "cold";
  return "freezing";
}

/** Mock sıcak/soğuk: yalnızca yazım benzerliği (gerçek modda LLM anlamsal yakınlığa bakar). */
export function spellingScore(secret: string, guess: string): number {
  const a = normalize(secret);
  const b = normalize(guess);
  const d = levenshtein(a, b);
  return Math.round(Math.max(0, 1 - d / Math.max(a.length, b.length, 1)) * 100);
}

/** Süre dolup kelime seçmeyen oyuncuya atanacak kelimeler. */
export const FALLBACK_WORDS = [
  "sinema", "cyborg", "deniz feneri", "kahve", "astronot", "kaktüs", "ejderha", "gitar",
  "şemsiye", "volkan", "bisiklet", "zürafa", "korsan", "piramit", "robot", "kale",
];

export function randomFallbackWord(exclude: string[] = []): string {
  const pool = FALLBACK_WORDS.filter((w) => !exclude.includes(w));
  return pool[Math.floor(Math.random() * pool.length)] ?? "kedi";
}
