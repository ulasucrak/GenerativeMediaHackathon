/**
 * fal entegrasyonu (yalnızca sunucu; FAL_KEY tarayıcıya gitmez).
 *
 * Detay Merdiveni: bir "sanat yönetmeni" LLM'i kelimeye özel plan çıkarır, görsel modeli
 * round round çizer. İki strateji (DRAW_STRATEGY):
 *  - chain (varsayılan): R1 boş kâğıda, her round bir öncekinin üstüne. R1 ~13 sn'de hazır.
 *  - reverse: önce renkli final sahne, diğerleri ondan paralel sadeleştirilir. Daha tutarlı
 *    ama R1 ~30+ sn'de hazır; uzun kelime seçme süresi olan modlar için.
 *
 * Bulutta Node fetch'in proxy kullanması için NODE_USE_ENV_PROXY=1 gerekir.
 */
import { LEVELS } from "../../shared/protocol.ts";
import { whitePngDataUri } from "./canvas.ts";
import { chainJob, parallelJob, CancelledError, type AiService } from "./types.ts";

const QUEUE = "https://queue.fal.run";
const KEY = process.env.FAL_KEY ?? "";
const MODELS = {
  llm: process.env.FAL_LLM_MODEL ?? "openrouter/router",
  llmUnderlying: process.env.FAL_LLM_UNDERLYING ?? "google/gemini-2.5-flash",
  edit: process.env.FAL_EDIT_MODEL ?? "google/nano-banana-2.1/edit",
  tts: process.env.FAL_TTS_MODEL ?? "fal-ai/elevenlabs/tts/multilingual-v2",
  video: process.env.FAL_VIDEO_MODEL ?? "fal-ai/wan/v2.2-5b/image-to-video",
};
const STRATEGY = process.env.DRAW_STRATEGY === "reverse" ? "reverse" : "chain";

/* ------------------------------ fal queue ------------------------------- */

async function falRun<T>(model: string, input: Record<string, unknown>, isCancelled = () => false): Promise<T> {
  const headers = { "Content-Type": "application/json", Authorization: `Key ${KEY}` };
  const sub = await fetch(`${QUEUE}/${model}`, { method: "POST", headers, body: JSON.stringify(input) });
  if (!sub.ok) throw new Error(`${model} submit ${sub.status}: ${(await sub.text()).slice(0, 300)}`);
  const { status_url, response_url, cancel_url } = (await sub.json()) as Record<string, string>;
  const started = Date.now();
  for (;;) {
    await new Promise((r) => setTimeout(r, 600));
    if (isCancelled()) {
      void fetch(cancel_url, { method: "PUT", headers }).catch(() => {});
      throw new CancelledError();
    }
    const st = (await (await fetch(status_url, { headers })).json()) as { status?: string };
    if (st.status === "COMPLETED") break;
    if (st.status !== "IN_QUEUE" && st.status !== "IN_PROGRESS") throw new Error(`${model}: ${JSON.stringify(st).slice(0, 300)}`);
    if (Date.now() - started > 120_000) throw new Error(`${model}: zaman aşımı`);
  }
  const res = await fetch(response_url, { headers });
  if (!res.ok) throw new Error(`${model} result ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

async function llm(prompt: string, system: string): Promise<string> {
  const data = await falRun<{ output: string }>(MODELS.llm, { model: MODELS.llmUnderlying, system_prompt: system, prompt });
  return data.output;
}

function extractJson<T>(text: string): T {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error(`LLM JSON döndürmedi: ${text.slice(0, 200)}`);
  return JSON.parse(m[0]) as T;
}

async function edit(image: string, prompt: string, isCancelled?: () => boolean): Promise<string> {
  const out = await falRun<{ images: { url: string }[] }>(
    MODELS.edit,
    { image_urls: [image], prompt, num_images: 1, output_format: "png" },
    isCancelled,
  );
  return out.images[0].url;
}

/* ---------------------------- sanat yönetmeni --------------------------- */

interface Plan {
  english: string;
  r1: string;
  r2: string;
  r3: string;
  r4: string;
  r5_target: string;
  r5_detail: string;
}

const DIRECTOR_SYSTEM =
  "You are the art director of a Pictionary-style guessing game. You always answer with a single JSON object, no prose.";

function directorPrompt(word: string): string {
  return `Secret word: "${word}" (may be Turkish; translate to English first).
The AI will draw ONE evolving image over 5 rounds. Each round adds to the previous image and makes the word EASIER to guess.
Round 1 must be HARD: one object only loosely ASSOCIATED with the word. It must NOT be the word itself, a part of it,
or its single most iconic symbol (bad: "coffee bean" for coffee, "film reel" for cinema; good: "a small saucer", "a folded ticket stub").
Round rules (fixed by the game):
- R1 line art: that one indirect object, thin black outlines only.
- R2 shading: add grey shading/volume, plus ONE more associated object (a bit more telling).
- R3 environment: add the surrounding place/background that clearly hints at the word.
- R4 color: color the whole scene; say which key colors to use.
- R5 pointing: a red circle + arrow on a CONCRETE, already visible, very telling object, and a magnified inset showing
  a specific close-up detail of it (never an empty area, a blank surface or a light effect).
Never use text, letters, numbers, logos or signs in any step.
Return JSON: {"english":"...","r1":"<object to draw>","r2":"<object to add>","r3":"<environment to add>","r4":"<coloring instructions>","r5_target":"<what to circle>","r5_detail":"<close-up detail for the inset>"}`;
}

async function makePlan(word: string): Promise<Plan> {
  const plan = extractJson<Plan>(await llm(directorPrompt(word), DIRECTOR_SYSTEM));
  console.log(`[fal] plan "${word}":`, JSON.stringify(plan));
  return plan;
}

/* ---------------------------- round şablonları -------------------------- */

const NO_TEXT =
  "Absolutely no text, letters, numbers, logos or brand names anywhere: signs, posters, screens, labels and packaging must be blank.";

/** Merdivenin 5 basamağı (chain stratejisi: her biri önceki görselin üstüne) */
const LADDER: ((p: Plan) => string)[] = [
  (p) => `On this blank white paper draw ONLY: ${p.r1}. Simple thin black pen line art, outlines only, no shading, no color, no background, centered, medium size. ${NO_TEXT}`,
  (p) => `Keep every existing line exactly as it is, same position. Add soft grey pencil shading and volume to what is drawn, and add: ${p.r2}, in the same black-and-white pencil style. Still no color and no background. ${NO_TEXT}`,
  (p) => `Keep everything already drawn exactly in place. Add the surrounding environment and background: ${p.r3}. Same black-and-white shaded pencil style, no color yet. ${NO_TEXT}`,
  (p) => `Keep the composition and every object exactly in place. Now color the entire scene: ${p.r4}. Keep the hand-drawn look. ${NO_TEXT}`,
  (p) => `Keep the colored scene exactly as it is. Draw a thick red circle around ${p.r5_target} with a red arrow pointing at it, and add a round magnified inset bubble in the top-right corner showing a close-up of ${p.r5_detail}. ${NO_TEXT}`,
];

/** reverse stratejisi: renkli final sahneden geriye sadeleştirme */
const REVERSE_BASE = (p: Plan) =>
  `On this blank white paper draw a hand-drawn, fully colored illustration of: ${p.r1} and ${p.r2}, set in ${p.r3}. Coloring: ${p.r4}. ${NO_TEXT}`;
const REVERSE: ((p: Plan) => string)[] = [
  (p) => `Turn this into a minimal sketch: keep ONLY ${p.r1}, exactly in its current position and size, as thin black pen outlines on plain white paper. Remove everything else, no shading, no color, no background. ${NO_TEXT}`,
  (p) => `Keep ONLY ${p.r1} and ${p.r2}, exactly in their current positions, as a black-and-white pencil drawing with soft grey shading on plain white paper. Remove the background and environment entirely, no color. ${NO_TEXT}`,
  () => `Convert this exact image into a black-and-white pencil drawing with grey shading. Keep every object and the background exactly in place, remove all color. ${NO_TEXT}`,
  () => "", // basamak 4 = base'in kendisi
  LADDER[4],
];


/* ------------------------------- servis --------------------------------- */

export function createFalAi(): AiService {
  if (!KEY) throw new Error("AI_MODE=fal için FAL_KEY gerekli");
  const rateCache = new Map<string, Promise<number>>();

  return {
    name: `fal (${MODELS.edit.split("/")[1]}, ${STRATEGY})`,

    startDrawing(word, rounds) {
      const levels = LEVELS[rounds] ?? LEVELS[5];
      const plan = makePlan(word);
      plan.catch(() => {});

      if (STRATEGY === "chain") {
        let cancelled = false;
        const job = chainJob(levels.length, async (i, prev) => {
          const p = await plan;
          const t = Date.now();
          const url = await edit(prev ?? whitePngDataUri(), LADDER[levels[i]](p), () => cancelled);
          console.log(`[fal] "${word}" R${i + 1} ${Date.now() - t}ms`);
          return url;
        });
        return { ...job, cancel: () => ((cancelled = true), job.cancel()) };
      }

      let base: Promise<string> | null = null;
      return parallelJob(levels.length, async (i, isCancelled) => {
        const p = await plan;
        base ??= edit(whitePngDataUri(), REVERSE_BASE(p), isCancelled);
        const b = await base;
        if (levels[i] === 3) return b;
        return edit(b, REVERSE[levels[i]](p), isCancelled);
      });
    },

    rateGuess(word, guess) {
      const key = `${word}\u0000${guess.toLocaleLowerCase("tr")}`;
      let cached = rateCache.get(key);
      if (!cached) {
        cached = llm(
          `Secret word: "${word}". A player guessed: "${guess}". Both may be Turkish.
Rate how semantically close the guess is to the secret word, 0-100:
95+ near-synonym or the same thing, 70-90 same scene/category and strongly related, 40-65 related, 15-35 weakly related, 0-10 unrelated.
Respond with JSON only: {"score": <number>}`,
          "You rate guesses in a word guessing game. You always answer with JSON only.",
        ).then((out) => Math.max(0, Math.min(100, Number(extractJson<{ score: number }>(out).score) || 0)));
        cached.catch(() => rateCache.delete(key));
        rateCache.set(key, cached);
      }
      return cached;
    },

    async makeHint(word) {
      const out = await llm(
        `Secret word: "${word}" (Turkish). Write ONE short, playful spoken hint in Turkish (max 12 words) for a guessing game.
Never say the word, its root, a translation or a rhyme of it. Respond with JSON only: {"hint": "..."}`,
        "You write hints for a Turkish word guessing game. You always answer with JSON only.",
      );
      return extractJson<{ hint: string }>(out).hint.trim();
    },

    async speak(text) {
      const out = await falRun<{ audio: { url: string } }>(MODELS.tts, { text });
      return out.audio.url;
    },

    async zoom(imageUrl, word) {
      return edit(
        imageUrl,
        `Keep this drawing exactly as it is. In the top-right corner add a round magnified inset bubble showing a close-up of one small but very telling detail that strongly hints at "${word}" (it may be Turkish). Match the drawing's current style. ${NO_TEXT}`,
      );
    },

    async animate(imageUrl) {
      const out = await falRun<{ video: { url: string } }>(MODELS.video, {
        image_url: imageUrl,
        prompt: "the hand-drawn illustration gently comes alive, subtle natural motion, same art style, no text",
      });
      return out.video.url;
    },
  };
}
