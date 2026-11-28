/**
 * fal integration. Server-side only: FAL_KEY never reaches the browser.
 *
 * Without FAL_KEY every function returns mock data (placeholder SVGs, a fixed
 * word list) so the whole game loop can be developed offline and for free.
 */
import { readFile } from "node:fs/promises";
import { fal } from "@fal-ai/client";
import { checkFrame, composeKeepingStrokes, fetchImage, type GuardReport } from "./stroke-guard";

const FAL_KEY = process.env.FAL_KEY?.trim();
/** FAL_MOCK=1 forces mock mode even when a key is set (free UI testing). */
export const MOCK_MODE = !FAL_KEY || process.env.FAL_MOCK === "1";

if (FAL_KEY && !MOCK_MODE) fal.config({ credentials: FAL_KEY });

const models = {
  llm: process.env.FAL_LLM_MODEL || "openrouter/router",
  llmUnderlying: process.env.FAL_LLM_UNDERLYING || "google/gemini-2.5-flash",
  // One edit model draws every stage: the first on a blank white canvas, then
  // each following part on top of the previous image. It keeps earlier strokes
  // intact (flux-kontext redrew them). Backup: google/nano-banana-2.1/edit
  edit: process.env.FAL_EDIT_MODEL || "openai/gpt-image-2.6/sunburst/edit",
  editQuality: process.env.FAL_EDIT_QUALITY || "low",
  // Used when the main model keeps changing earlier strokes (see stroke-guard.ts).
  editFallback: process.env.FAL_EDIT_FALLBACK_MODEL || "google/nano-banana-2.1/edit",
  // Video is slow on every model we tried (~1.5–3 min), see the Canlandır joker UI.
  video: process.env.FAL_VIDEO_MODEL || "fal-ai/ltxv-13b-098-distilled/image-to-video",
  tts: process.env.FAL_TTS_MODEL || "fal-ai/minimax/speech-02-turbo",
};

// Note: don't say "stick figure" here, the model then adds a little person to every image.
const STYLE =
  "Simple hand-drawn doodle with thick black marker lines on plain white paper, minimal, no shading, no color. Draw nothing else: no people, no text, no letters.";

/* ------------------------------- helpers -------------------------------- */

async function run<T>(model: string, input: Record<string, unknown>): Promise<T> {
  const res = await fal.subscribe(model, { input, logs: false });
  return res.data as T;
}

async function llm(prompt: string, system: string): Promise<string> {
  const data = await run<{ output: string }>(models.llm, {
    model: models.llmUnderlying,
    system_prompt: system,
    prompt,
  });
  return data.output;
}

function extractJson<T>(text: string): T {
  const match = text.match(/[\[{][\s\S]*[\]}]/);
  if (!match) throw new Error(`LLM did not return JSON: ${text.slice(0, 200)}`);
  return JSON.parse(match[0]) as T;
}

function mockImage(label: string, step: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="100%" height="100%" fill="#fff"/><text x="50%" y="45%" font-family="sans-serif" font-size="28" text-anchor="middle">MOCK step ${step}</text><text x="50%" y="55%" font-family="sans-serif" font-size="24" text-anchor="middle" fill="#666">${label.replace(/[<&>]/g, "")}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const MOCK_WORDS = ["bisiklet", "zürafa", "deniz feneri", "astronot", "kaktüs", "ejderha", "gitar", "şemsiye"];

/* ------------------------------ public API ------------------------------- */

/** 3 word suggestions for the duel word-pick screen. */
const CATEGORIES = ["hayvanlar", "yiyecekler", "taşıtlar", "meslekler", "ev eşyaları", "doğa", "spor", "müzik aletleri", "giysiler", "fantastik varlıklar", "binalar", "aletler"];

export async function suggestWords(count = 3, language = "Turkish"): Promise<string[]> {
  if (MOCK_MODE) return [...MOCK_WORDS].sort(() => Math.random() - 0.5).slice(0, count);
  // Random categories keep the LLM from suggesting the same few words every time.
  const cats = [...CATEGORIES].sort(() => Math.random() - 0.5).slice(0, count).join(", ");
  const out = await llm(
    `Give ${count} different concrete, easily drawable nouns for a Pictionary-style game, in ${language}, one from each of these categories: ${cats}. Avoid the most obvious choices. Mix easy and medium difficulty, single words preferred. Respond with a JSON array of strings only, no prose.`,
    "You are a word generator for a drawing guessing game. You always answer with JSON only.",
  );
  return extractJson<string[]>(out).slice(0, count);
}

/**
 * Split a word into ordered drawing parts, from least to most revealing.
 * e.g. "bisiklet" -> ["two wheels", "frame", "handlebar", "pedals", "seat"]
 */
export async function splitIntoParts(word: string, maxParts = 5): Promise<string[]> {
  if (MOCK_MODE) return Array.from({ length: maxParts }, (_, i) => `parça ${i + 1}`);
  const out = await llm(
    `The secret word is "${word}" (it may be Turkish or another language; translate it to English first).
Plan a simple black-marker doodle of exactly this object/concept, built up in ${maxParts} sequential steps.
Order the steps from LEAST revealing to MOST revealing so it is hard to guess early; the last step makes it obvious.
Each step is a short English phrase describing only what to ADD to the drawing (e.g. "four straight legs", "a flat rectangular top").
Never write the word itself or any letters into the drawing.
Respond with JSON only, no prose: {"english": "<translation>", "parts": ["...", "..."]}`,
    "You plan step-by-step doodles for a drawing guessing game. You always answer with a single JSON object.",
  );
  const parsed = extractJson<{ english?: string; parts?: string[] } | string[]>(out);
  const parts = Array.isArray(parsed) ? parsed : parsed.parts ?? [];
  if (parts.length === 0) throw new Error(`No drawing parts for "${word}"`);
  return parts.slice(0, maxParts);
}

let blankCanvasUrl: Promise<string> | null = null;

/** A plain white square uploaded to fal storage once, used as the first canvas. */
function getBlankCanvas(): Promise<string> {
  blankCanvasUrl ??= (async () => {
    const png = await readFile(new URL("./assets/blank-canvas.png", import.meta.url));
    return fal.storage.upload(new Blob([png], { type: "image/png" }));
  })().catch((err) => {
    blankCanvasUrl = null; // retry next time
    throw err;
  });
  return blankCanvasUrl;
}

async function edit(imageUrl: string, prompt: string, model = models.edit): Promise<string> {
  const input: Record<string, unknown> =
    model === models.edit
      ? { image_urls: [imageUrl], prompt, quality: models.editQuality, num_images: 1, output_format: "png" }
      : { image_urls: [imageUrl], prompt, num_images: 1, output_format: "png", resolution: "1K" };
  const data = await run<{ images: { url: string }[] }>(model, input);
  return data.images[0].url;
}

/** First stage: draw the first part on a blank white canvas. */
export async function drawFirstStage(part: string): Promise<string> {
  if (MOCK_MODE) return mockImage(part, 1);
  return edit(await getBlankCanvas(), `On this blank white paper, draw only: ${part}. ${STYLE}`);
}

export interface AddPartResult {
  url: string;
  /** Guard report of the frame that was used (before compositing). */
  report: GuardReport;
  attempts: { model: string; report: GuardReport }[];
}

/**
 * Following stages: add one part onto the previous drawing.
 *
 * Every candidate frame goes through the stroke guard. If the model changed
 * earlier strokes we retry once, then switch to the fallback model. The frame we
 * ship is always the previous image darken-blended over the candidate, so old
 * strokes are kept pixel for pixel no matter what the model did.
 */
export async function addPart(previousImageUrl: string, part: string, step: number): Promise<AddPartResult> {
  const prompt = `Add only this to the drawing: ${part}. Keep every existing line exactly as it is, same position and thickness. ${STYLE}`;
  return addPartGuarded(previousImageUrl, part, step, (url, model) => edit(url, prompt, model));
}

/** Guarded add with an injectable editor (used by tests and by mock mode). */
export async function addPartGuarded(
  previousImageUrl: string,
  part: string,
  step: number,
  editor: (url: string, model: string) => Promise<string>,
): Promise<AddPartResult> {
  if (MOCK_MODE && !process.env.STROKE_GUARD_TEST) {
    const ok = { preserved: 1, added: 1, ok: true };
    return { url: mockImage(part, step), report: ok, attempts: [] };
  }
  const prev = await fetchImage(previousImageUrl);
  const plan = [models.edit, models.edit, models.editFallback];
  const attempts: AddPartResult["attempts"] = [];
  let best: { buf: Buffer; report: GuardReport } | null = null;

  for (const model of plan) {
    let buf: Buffer;
    try {
      buf = await fetchImage(await editor(previousImageUrl, model));
    } catch (err) {
      console.warn(`[stroke-guard] ${model} failed:`, (err as Error).message);
      continue;
    }
    const report = await checkFrame(prev, buf);
    attempts.push({ model, report });
    console.log(
      `[stroke-guard] step ${step} ${model}: preserved ${(report.preserved * 100).toFixed(1)}% added ${(report.added * 100).toFixed(2)}% ${report.ok ? "OK" : "REJECTED"}`,
    );
    if (!best || score(report) > score(best.report)) best = { buf, report };
    if (report.ok) break;
  }
  if (!best) throw new Error("Çizim adımı üretilemedi");

  const composed = await composeKeepingStrokes(prev, best.buf);
  return { url: await storeImage(composed), report: best.report, attempts };
}

const score = (r: GuardReport) => r.preserved + (r.added > 0 ? 0.01 : 0);

/** Upload a PNG to fal storage (live) or inline it as a data URL (tests / mock). */
async function storeImage(png: Buffer): Promise<string> {
  if (MOCK_MODE) return `data:image/png;base64,${png.toString("base64")}`;
  return fal.storage.upload(new Blob([new Uint8Array(png)], { type: "image/png" }));
}

/** Joker "Canlandır": animate the current drawing into a short clip (~1 min). */
export async function animate(imageUrl: string): Promise<string | null> {
  if (MOCK_MODE) return null;
  const prompt =
    "The black line doodle on white paper comes alive with a small playful hand-drawn wiggle animation. Keep the drawing, the white paper and the camera still. No new objects, no text.";
  const input: Record<string, unknown> = models.video.includes("ltx")
    ? { image_url: imageUrl, prompt, num_frames: 73, resolution: "480p", aspect_ratio: "1:1" }
    : { image_url: imageUrl, prompt, duration: "5" };
  const data = await run<{ video: { url: string } }>(models.video, input);
  return data.video.url;
}

/** Joker "Sesli ipucu": a short Turkish hint (text + speech) that doesn't say the word. */
export async function audioHint(word: string): Promise<{ text: string; audioUrl: string | null }> {
  if (MOCK_MODE) return { text: `Mock ipucu: ${[...word].length} harfli bir şey.`, audioUrl: null };
  const raw = await llm(
    `Gizli kelime: "${word}". Bu kelime için Türkçe, eğlenceli, en fazla 12 kelimelik tek bir ipucu cümlesi yaz. Kelimeyi, kökünü veya çevirisini asla kullanma. Sadece cümleyi yaz.`,
    "Bir tahmin oyunu için kısa ipuçları yazıyorsun.",
  );
  const text = raw.trim().replace(/^["“]|["”]$/g, "");
  try {
    const data = await run<{ audio: { url: string } }>(models.tts, { text, language_boost: "Turkish" });
    return { text, audioUrl: data.audio.url };
  } catch (err) {
    console.warn("[audioHint] tts failed:", (err as Error).message);
    return { text, audioUrl: null };
  }
}
