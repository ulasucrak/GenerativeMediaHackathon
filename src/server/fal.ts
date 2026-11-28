/**
 * fal integration. Server-side only: FAL_KEY never reaches the browser.
 *
 * Without FAL_KEY every function returns mock data (placeholder SVGs, a fixed
 * word list) so the whole game loop can be developed offline and for free.
 */
import { fal } from "@fal-ai/client";

const FAL_KEY = process.env.FAL_KEY?.trim();
export const MOCK_MODE = !FAL_KEY;

if (FAL_KEY) fal.config({ credentials: FAL_KEY });

const models = {
  llm: process.env.FAL_LLM_MODEL || "fal-ai/any-llm",
  llmUnderlying: process.env.FAL_LLM_UNDERLYING || "google/gemini-flash-1.5",
  image: process.env.FAL_IMAGE_MODEL || "fal-ai/flux/schnell",
  edit: process.env.FAL_EDIT_MODEL || "fal-ai/flux-kontext/dev",
  video: process.env.FAL_VIDEO_MODEL || "fal-ai/kling-video/v1.6/standard/image-to-video",
  tts: process.env.FAL_TTS_MODEL || "fal-ai/kokoro/american-english",
};

const STYLE =
  "simple black stick-figure doodle on plain white paper, thick marker lines, minimal, no text, no letters";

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
export async function suggestWords(count = 3, language = "Turkish"): Promise<string[]> {
  if (MOCK_MODE) return [...MOCK_WORDS].sort(() => Math.random() - 0.5).slice(0, count);
  const out = await llm(
    `Give ${count} different concrete, drawable nouns for a Pictionary-style game, in ${language}. Return a JSON array of strings only.`,
    "You are a word generator for a drawing guessing game.",
  );
  return extractJson<string[]>(out).slice(0, count);
}

/**
 * Split a word into ordered drawing parts, from least to most revealing.
 * e.g. "bisiklet" -> ["two wheels", "frame", "handlebar", "pedals", "seat"]
 */
export async function splitIntoParts(word: string, maxParts = 5): Promise<string[]> {
  if (MOCK_MODE) return Array.from({ length: maxParts }, (_, i) => `${word} – part ${i + 1}`);
  const out = await llm(
    `Word: "${word}". Split drawing it into ${maxParts} sequential parts, ordered from LEAST revealing to MOST revealing, so the word is hard to guess early. Each part is a short English phrase describing what to add. Return a JSON array of strings only.`,
    "You plan step-by-step stick-figure drawings for a guessing game.",
  );
  return extractJson<string[]>(out).slice(0, maxParts);
}

/** First stage: text-to-image. */
export async function drawFirstStage(part: string): Promise<string> {
  if (MOCK_MODE) return mockImage(part, 1);
  const data = await run<{ images: { url: string }[] }>(models.image, {
    prompt: `${part}. ${STYLE}`,
    image_size: "square",
    num_images: 1,
  });
  return data.images[0].url;
}

/** Following stages: image-edit adds one part onto the previous drawing. */
export async function addPart(previousImageUrl: string, part: string, step: number): Promise<string> {
  if (MOCK_MODE) return mockImage(part, step);
  const data = await run<{ images: { url: string }[] }>(models.edit, {
    image_url: previousImageUrl,
    prompt: `Add ${part} to this drawing. Keep everything already drawn unchanged. ${STYLE}`,
  });
  return data.images[0].url;
}

/** Joker "Canlandır": animate the current drawing into a short clip. */
export async function animate(imageUrl: string): Promise<string | null> {
  if (MOCK_MODE) return null;
  const data = await run<{ video: { url: string } }>(models.video, {
    image_url: imageUrl,
    prompt: "the stick figure doodle comes alive and moves slightly, hand-drawn animation",
    duration: "5",
  });
  return data.video.url;
}

/** Joker "Sesli ipucu": a spoken hint that doesn't say the word. */
export async function audioHint(word: string): Promise<string | null> {
  if (MOCK_MODE) return null;
  const hint = await llm(
    `Write one short, playful hint (max 12 words) for the word "${word}" without saying the word or its translation.`,
    "You write hints for a guessing game.",
  );
  const data = await run<{ audio: { url: string } }>(models.tts, { prompt: hint.trim() });
  return data.audio.url;
}
