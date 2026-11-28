import { spellingScore } from "../words.ts";
import { chainJob, type AiService } from "./types.ts";

const STAGE_MS = Number(process.env.MOCK_STAGE_MS ?? 2500);

const STYLES = [{ label: "Çizgi" }, { label: "Gölge" }, { label: "Ortam" }, { label: "Renk" }, { label: "İşaret" }];

/**
 * Yapay zekâ kapalıyken (FAL_KEY yok) gösterilen yer tutucu: açıkça "çizim yok" der,
 * round numarası ve seviyesi okunur ki akış yine test edilebilsin.
 */
export function mockImage(_word: string, round: number): string {
  const st = STYLES[Math.min(round, STYLES.length - 1)];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<rect width="512" height="512" fill="#f4f1ea"/>
<rect x="24" y="24" width="464" height="464" rx="24" fill="none" stroke="#b9b2a5" stroke-width="4" stroke-dasharray="14 12"/>
<text x="256" y="200" font-family="sans-serif" font-size="64" text-anchor="middle">🎨</text>
<text x="256" y="262" font-family="sans-serif" font-size="30" font-weight="700" fill="#5d5866" text-anchor="middle">Yapay zekâ kapalı</text>
<text x="256" y="300" font-family="sans-serif" font-size="20" fill="#8a8492" text-anchor="middle">FAL_KEY yok, gerçek çizim üretilmedi</text>
<text x="256" y="370" font-family="sans-serif" font-size="26" font-weight="700" fill="#1d1b26" text-anchor="middle">R${round + 1} · ${st.label}</text>
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const mockAi: AiService = {
  name: "mock",
  startDrawing(word, rounds) {
    return chainJob(rounds, async (i) => {
      await new Promise((r) => setTimeout(r, STAGE_MS * (0.6 + Math.random() * 0.8)));
      return mockImage(word, i);
    });
  },
  async rateGuess(word, guess) {
    return spellingScore(word, guess);
  },
  async zoom(_imageUrl, word) {
    await new Promise((r) => setTimeout(r, Math.min(STAGE_MS, 1500)));
    return mockImage(word, 4);
  },
  async animate() {
    await new Promise((r) => setTimeout(r, Math.min(STAGE_MS, 1500)));
    return null;
  },
};
