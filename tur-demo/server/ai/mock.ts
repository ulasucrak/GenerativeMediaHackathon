import { spellingScore } from "../words.ts";
import { chainJob, type AiService } from "./types.ts";

const STAGE_MS = Number(process.env.MOCK_STAGE_MS ?? 2500);

const STYLES = [
  { bg: "#ffffff", fg: "#111", fill: "none", label: "Çizgi" },
  { bg: "#ffffff", fg: "#333", fill: "#bbb", label: "Gölge" },
  { bg: "#d9d9d9", fg: "#222", fill: "#999", label: "Ortam" },
  { bg: "#bfe3ff", fg: "#7a3b00", fill: "#f4a63a", label: "Renk" },
  { bg: "#bfe3ff", fg: "#7a3b00", fill: "#f4a63a", label: "İşaret" },
];

function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** Kelimeyi ele vermeyen, round'a göre "detaylanan" yer tutucu SVG. */
export function mockImage(word: string, round: number): string {
  const st = STYLES[Math.min(round, STYLES.length - 1)];
  const h = hash(word);
  const shapes = Array.from({ length: 2 + round }, (_, k) => {
    const x = 120 + ((h >>> (k * 3)) % 260);
    const y = 140 + ((h >>> (k * 5)) % 220);
    const r = 30 + ((h >>> (k * 7)) % 50);
    return k % 2
      ? `<rect x="${x - r}" y="${y - r}" width="${r * 2}" height="${r * 1.4}" rx="10" fill="${st.fill}" stroke="${st.fg}" stroke-width="5"/>`
      : `<circle cx="${x}" cy="${y}" r="${r}" fill="${st.fill}" stroke="${st.fg}" stroke-width="5"/>`;
  }).join("");
  const marker =
    round >= 4
      ? `<circle cx="380" cy="150" r="70" fill="none" stroke="#e00" stroke-width="8"/><path d="M250 300 L330 200" stroke="#e00" stroke-width="8"/>`
      : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" fill="${st.bg}"/>${shapes}${marker}<text x="20" y="490" font-family="sans-serif" font-size="22" fill="#555">MOCK · R${round + 1} ${st.label}</text></svg>`;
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
  async makeHint(word) {
    return `Mock ipucu: ${[...word].length} harfli bir şey.`;
  },
  async speak() {
    await new Promise((r) => setTimeout(r, 300));
    return null;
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
