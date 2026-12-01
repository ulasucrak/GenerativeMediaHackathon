/**
 * fal integration. Server-side only: FAL_KEY never reaches the browser.
 *
 * Without FAL_KEY every function returns mock data (placeholder SVGs, a fixed
 * word list) so the whole game loop can be developed offline and for free.
 */
import { readFile } from "node:fs/promises";
import { fal } from "@fal-ai/client";
import { checkFrame, composeKeepingStrokes, fetchImage, MIN_ADDED as MIN_ADDED_SHARE, type GuardReport } from "./stroke-guard";
import { LAYER_COLORS, MAX_LAYERS } from "./layer-split";

const FAL_KEY = process.env.FAL_KEY?.trim();
/** FAL_MOCK=1 forces mock mode even when a key is set (free UI testing). */
export const MOCK_MODE = !FAL_KEY || process.env.FAL_MOCK === "1";

if (FAL_KEY && !MOCK_MODE) fal.config({ credentials: FAL_KEY });

const models = {
  llm: process.env.FAL_LLM_MODEL || "openrouter/router",
  llmUnderlying: process.env.FAL_LLM_UNDERLYING || "google/gemini-2.5-flash",
  visionLlm: process.env.FAL_VISION_MODEL || "openrouter/router/vision",
  // One edit model draws every stage: the first on a blank white canvas, then
  // each following part on top of the previous image. It keeps earlier strokes
  // intact (flux-kontext redrew them). Backup: google/nano-banana-2.1/edit
  edit: process.env.FAL_EDIT_MODEL || "openai/gpt-image-2.6/sunburst/edit",
  editQuality: process.env.FAL_EDIT_QUALITY || "low",
  // Benchmarked: "low" reasoning cut gpt-image steps from ~13s to ~10s with the same stroke keeping.
  editReasoning: process.env.FAL_EDIT_REASONING || "low",
  // Used when the main model keeps changing earlier strokes (see stroke-guard.ts).
  editFallback: process.env.FAL_EDIT_FALLBACK_MODEL || "google/nano-banana-2.1/edit",
  // "layers" pipeline: ONE call draws the finished, color-coded doodle (see layer-split.ts).
  // Benchmarked 2026-11-28: sunburst low at 1024px 7-11 s, cleanest lines; klein 9B ~2 s, weaker drawings.
  layerDraw: process.env.FAL_LAYER_MODEL || "openai/gpt-image-2.6/sunburst/edit",
  layerFallback: process.env.FAL_LAYER_FALLBACK_MODEL || "fal-ai/flux-2/klein/9b/edit",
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

/** The planner would not (or could not) plan this word: not suitable for the game, or not drawable. */
export class UnsuitableWordError extends Error {
  constructor(word: string, detail = "") {
    super(`Word "${word}" is not suitable for drawing${detail ? `: ${detail.slice(0, 160)}` : ""}`);
    this.name = "UnsuitableWordError";
  }
}

/**
 * True when the error comes from the drawing service being unavailable (no credit,
 * key refused, rate limit, network) rather than from the word. Swapping the word
 * would not help then: the next word fails the same way.
 */
export function isServiceError(err: unknown): boolean {
  const e = err as { status?: number; message?: string; cause?: { code?: string } } | null;
  if (!e) return false;
  if (typeof e.status === "number" && [401, 402, 403, 429].includes(e.status)) return true;
  if (typeof e.status === "number" && e.status >= 500) return true;
  const msg = `${e.message ?? ""} ${e.cause?.code ?? ""}`;
  return /forbidden|unauthori[sz]ed|exhausted balance|user is locked|fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN/i.test(msg);
}

/**
 * LLM call with a second, identical request if the first is slow: the planner
 * usually answers in ~2 s but now and then takes 10-20 s. The first answer wins.
 */
async function llmHedged(prompt: string, system: string, hedgeMs = Number(process.env.LLM_HEDGE_MS ?? 4500)): Promise<string> {
  const first = llm(prompt, system);
  first.catch(() => {}); // handled through Promise.any below
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = await Promise.race([first.then(() => false, () => false), new Promise<boolean>((res) => (timer = setTimeout(res, hedgeMs, true)))]);
  clearTimeout(timer);
  if (!slow) return first;
  return Promise.any([first, llm(prompt, system)]).catch((err: AggregateError) => {
    throw err.errors?.[0] ?? err;
  });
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
// Only categories whose words have one obvious simple line icon. (Places, institutions,
// professions and soft clothing like "üniversite" or "atkı" came out incoherent.)
const CATEGORIES = ["hayvanlar", "meyve ve sebzeler", "taşıtlar", "ev eşyaları", "doğa", "spor aletleri", "müzik aletleri", "fantastik varlıklar", "aletler", "mutfak eşyaları", "oyuncaklar"];

export async function suggestWords(count = 3, language = "Turkish"): Promise<string[]> {
  if (MOCK_MODE) return [...MOCK_WORDS].sort(() => Math.random() - 0.5).slice(0, count);
  // Random categories keep the LLM from suggesting the same few words every time.
  const cats = [...CATEGORIES].sort(() => Math.random() - 0.5).slice(0, count).join(", ");
  const out = await llm(
    `Give ${count} different nouns for a drawing guessing game, in ${language}, one from each of these categories: ${cats}.
Every word must be a concrete physical object that a child could recognise from a simple black line icon with a distinctive silhouette (like "gitar", "kaplumbağa", "şemsiye").
Do NOT give places, buildings, institutions, professions, abstract ideas, soft clothing or anything that needs text or color to recognise.
Avoid the most obvious choices. Single words preferred. Respond with a JSON array of strings only, no prose.`,
    "You are a word generator for a drawing guessing game. You always answer with JSON only.",
  );
  return extractJson<string[]>(out).slice(0, count);
}

export interface DrawingPlan {
  /** English name of the thing being drawn (for the image model, never shown). */
  subject: string;
  /** One sentence describing the final simple icon and its layout. */
  depiction: string;
  /** What each step adds, with where on the canvas. */
  parts: string[];
}

/**
 * Plan the drawing: pick one iconic, coherent depiction of the word, then split it
 * into steps from least to most revealing, each saying what to add and where.
 */
export async function planDrawing(word: string, maxParts = 5): Promise<DrawingPlan> {
  if (MOCK_MODE)
    return { subject: word, depiction: "mock", parts: Array.from({ length: maxParts }, (_, i) => `parça ${i + 1}`) };
  const out = await llm(
    `The secret word is "${word}" (it may be Turkish; translate it to English first).
1. Choose ONE simple, iconic black line drawing that makes this word guessable, like an emoji or a road-sign icon.
   For places, abstract or hard words use the most recognisable symbol (e.g. university -> a classical building with columns, a triangular roof and a graduation cap above it; scarf -> a long striped scarf with fringed ends, loosely wrapped like an S).
   The FINISHED icon is centred and fills about 70% of a square canvas. Plan the layout of the finished icon first.
2. Split drawing that icon into exactly ${maxParts} steps, ordered from LEAST revealing to MOST revealing.
   The early steps must stay AMBIGUOUS: after step 1 and step 2 a viewer should not be able to name the object (step 1 is one plain generic shape such as an oval, a rectangle or a line that could be many things).
   Save the most characteristic features (the ones that give it away) for the LAST two steps.
   Step 1 is the main outline shape, drawn at the exact position and size it has in the FINISHED icon, leaving empty room for parts that stick out later
   (e.g. guitar: the body in the lower half, so the neck and headstock fit above it; airplane: the body across the middle, leaving room for the wings). Say that position in step 1.
   Every later step ADDS one element and names the existing element it attaches to plus the side, so it can't be misplaced
   (e.g. "two triangular ears on top of the circle, left and right"; for an airplane: "two small wheels under the middle of the body (fuselage), NOT on the wings").
   Keep it realistic: parts go where they are on the real object.
   Never add letters, numbers, text or extra objects that are not part of the icon.
Respond with JSON only: {"subject": "<english word>", "depiction": "<one sentence>", "parts": ["...", "..."]}`,
    "You plan step-by-step line drawings for a drawing guessing game. You always answer with a single JSON object.",
  );
  const parsed = extractJson<Partial<DrawingPlan> | string[]>(out);
  const parts = Array.isArray(parsed) ? parsed : (parsed.parts ?? []);
  if (parts.length === 0) throw new Error(`No drawing parts for "${word}"`);
  return {
    subject: (!Array.isArray(parsed) && parsed.subject) || word,
    depiction: (!Array.isArray(parsed) && parsed.depiction) || "",
    parts: parts.slice(0, maxParts).map(String),
  };
}

/** Back-compat helper: just the parts. */
export async function splitIntoParts(word: string, maxParts = 5): Promise<string[]> {
  return (await planDrawing(word, maxParts)).parts;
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
      ? { image_urls: [imageUrl], prompt, quality: models.editQuality, reasoning_effort: models.editReasoning, num_images: 1, output_format: "png" }
      : { image_urls: [imageUrl], prompt, num_images: 1, output_format: "png", resolution: "1K" };
  const data = await run<{ images: { url: string }[] }>(model, input);
  return data.images[0].url;
}

/* ---------------- "layers" pipeline (default): one color-coded drawing ---------------- */

/**
 * Plan for the layers pipeline. The finished doodle is drawn once, so parts are
 * always in place and the plan is free to reveal small generic pieces first and
 * keep the silhouette for the end (an additive chain could not do that).
 */
export async function planLayers(word: string, maxParts = 5): Promise<DrawingPlan> {
  const n = Math.min(maxParts, MAX_LAYERS);
  if (MOCK_MODE) {
    // Tests: MOCK_PLAN_MS delays the answer like the real planner (~2 s).
    await new Promise((r) => setTimeout(r, Number(process.env.MOCK_PLAN_MS ?? 0)));
    // Tests: MOCK_UNSUITABLE_WORDS="a,b" makes those words fail like a refused word would.
    if ((process.env.MOCK_UNSUITABLE_WORDS ?? "").split(",").includes(word)) throw new UnsuitableWordError(word, "mock");
    // Tests: MOCK_SERVICE_DOWN_WORDS="a,b" fails like fal does when the account has no credit.
    if ((process.env.MOCK_SERVICE_DOWN_WORDS ?? "").split(",").includes(word)) throw Object.assign(new Error("Forbidden"), { status: 403 });
    return { subject: word, depiction: "mock", parts: Array.from({ length: n }, (_, i) => `parça ${i + 1}`) };
  }
  const prompt = `Secret word: "${word}"`;
  const system = `You plan a drawing guessing game. A simple line doodle of a secret word is revealed in ${n} stages; players guess as early as they can.
The finished doodle is drawn ONCE by an image model, so parts are always in the right place. You only choose how to cut the finished doodle into ${n} parts and in which order to reveal them.
Rules:
- The secret word is most likely Turkish (e.g. "ev" = house, "uçak" = airplane). Translate it to English. Describe ONE iconic, simple doodle of it in a sentence (the view a child would draw). For places, abstract or hard words use the most recognisable symbol.
- Cut it into exactly ${n} parts that together cover every line of the doodle. Each part is a visible group of lines (e.g. "the two wheels", "the tail fin"), never a single dot. The first parts should each be roughly 10-20% of the drawing, so every stage visibly adds something.
- Order them from LEAST revealing to MOST revealing. Positions are fixed, so do NOT start with the body/outline: generic pieces floating in place (circles, short bars, a base, feet, a handle) are the best first reveals. Keep the silhouette-defining shape and the single most iconic feature (e.g. a cat's ears, an elephant's trunk) for the LAST two stages.
- Seeing stages 1+2 a viewer should not be able to name the object.
- Never plan letters, numbers or text.
- Plan EVERY word you are given. Names of people, teams, brands, companies, games, films, places, slang, made-up or misspelled words and abstract ideas are all fine: draw the most recognisable harmless symbol for them (e.g. "chelsea" -> a football with a lion crest, "gta 6" -> a sports car under palm trees, "fal ai" -> a friendly robot holding a paintbrush). Feelings, actions, body parts, clothing, weapons, drinks ("sarılma", "öpücük", "kalça", "sutyen", "bıçak", "bira") are fine too, drawn in a simple harmless way.
- The single exception: a word that is pornographic / sexually explicit, or a hateful slur. Only then answer exactly {"unsuitable": true}.
Answer with a single JSON object only: {"english":"...","depiction":"...","parts":[${Array.from({ length: n }, () => '"..."').join(",")}]}`;

  // A refusal comes back as prose instead of JSON. One more try (it can also be a
  // glitch), then the word counts as unsuitable and the caller picks another one.
  let lastOutput = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    lastOutput = await llmHedged(prompt, system);
    let parsed: { unsuitable?: boolean; english?: string; depiction?: string; parts?: string[] };
    try {
      parsed = extractJson(lastOutput);
    } catch {
      continue;
    }
    if (parsed.unsuitable) throw new UnsuitableWordError(word, "flagged by the planner");
    const parts = (parsed.parts ?? []).slice(0, n).map(String);
    if (parts.length === 0) continue;
    return { subject: parsed.english || word, depiction: parsed.depiction || `a ${parsed.english || word}`, parts };
  }
  throw new UnsuitableWordError(word, lastOutput);
}

/** Prompt for the finished doodle with one line color per planned part (in reveal order). */
export function colorCodedPrompt(plan: DrawingPlan): string {
  const legend = plan.parts.map((part, i) => `- ${LAYER_COLORS[i].name.toUpperCase()} lines: ${part}`).join("\n");
  return `On this blank white paper draw a simple hand-drawn marker doodle of a ${plan.subject}: ${plan.depiction}
Line art only: thick uniform marker lines, no fills, no shading, plain white background, centred, filling about 70% of the paper. No text, no letters, no people, no extra objects.
COLOR CODE, follow it exactly. Every line of a part is drawn in that part's single flat color and no other part uses that color. Do not use black anywhere:
${legend}`;
}

/**
 * Draw the finished, color-coded doodle in ONE call. `which` picks the main model
 * (sunburst) or the fast fallback (klein). Returns the image URL.
 */
export async function drawColorCoded(plan: DrawingPlan, which: "primary" | "fallback" = "primary"): Promise<string> {
  if (MOCK_MODE) {
    await new Promise((r) => setTimeout(r, Number(process.env.MOCK_STEP_MS ?? 0)));
    return mockImage(plan.subject, plan.parts.length);
  }
  const model = which === "primary" ? models.layerDraw : models.layerFallback;
  const base = { image_urls: [await getBlankCanvas()], prompt: colorCodedPrompt(plan), num_images: 1, output_format: "png" };
  const input: Record<string, unknown> = model.includes("gpt-image")
    ? { ...base, quality: models.editQuality, reasoning_effort: models.editReasoning, image_size: "square" }
    : { ...base, image_size: "square_hd" };
  const data = await run<{ images: { url: string }[] }>(model, input);
  return data.images[0].url;
}

export const layerModels = { primary: models.layerDraw, fallback: models.layerFallback };

/* ---------------- simple pipeline (DRAWING_PIPELINE=additive; the first version's prompts) ---------------- */

/** The first version's plan: parts from least to most revealing, nothing else. */
export async function planSimple(word: string, maxParts = 5): Promise<DrawingPlan> {
  if (MOCK_MODE) return { subject: word, depiction: "", parts: Array.from({ length: maxParts }, (_, i) => `parça ${i + 1}`) };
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
  const parts = Array.isArray(parsed) ? parsed : (parsed.parts ?? []);
  if (parts.length === 0) throw new Error(`No drawing parts for "${word}"`);
  return { subject: (!Array.isArray(parsed) && parsed.english) || word, depiction: "", parts: parts.slice(0, maxParts).map(String) };
}

export async function drawFirstStageSimple(part: string): Promise<string> {
  if (MOCK_MODE) return drawFirstStage(part);
  return edit(await getBlankCanvas(), `On this blank white paper, draw only: ${part}. ${STYLE}`);
}

/**
 * One edit call, no retries. The stroke lock is the only guard: if the model
 * touched an old line, the previous frame is darken-blended over its result so
 * old lines always stay; if it kept every line, its frame is used as is.
 */
export async function addPartSimple(previousImageUrl: string, part: string, step: number, prevBuffer?: Buffer): Promise<AddPartResult> {
  if (MOCK_MODE) return addPartGuarded(previousImageUrl, part, step, async () => previousImageUrl);
  const prompt = `Add only this to the drawing: ${part}. Keep every existing line exactly as it is, same position and thickness. ${STYLE}`;
  const [prev, url] = await Promise.all([prevBuffer ? Promise.resolve(prevBuffer) : fetchImage(previousImageUrl), edit(previousImageUrl, prompt)]);
  const buf = await fetchImage(url);
  const report = await checkFrame(prev, buf);
  const attempts = [{ model: models.edit, report }];
  console.log(`[stroke-lock] step ${step}: preserved ${(report.preserved * 100).toFixed(1)}% added ${(report.added * 100).toFixed(2)}%`);
  if (report.preserved >= 0.995) return { url, buffer: buf, report, attempts };
  const composed = await composeKeepingStrokes(prev, buf);
  return { url: await storeImage(composed), buffer: composed, report, attempts };
}

/* ------------------- "final first" pipeline (drawing-job.ts) ------------------- */

/** Draw the finished picture with every planned part, in one go. */
export async function drawFinal(plan: DrawingPlan): Promise<string> {
  if (MOCK_MODE) {
    await new Promise((r) => setTimeout(r, Number(process.env.MOCK_STEP_MS ?? 0)));
    return mockImage(plan.subject, plan.parts.length);
  }
  const parts = plan.parts.map((p, i) => `${i + 1}. ${p}`).join("\n");
  return edit(
    await getBlankCanvas(),
    `On this blank white paper, draw ${plan.depiction || plan.subject}. It must contain exactly these elements, each where it belongs on the object:\n${parts}\nCentred, filling about 70% of the paper. ${STYLE}`,
  );
}

/**
 * Erase the given parts from the finished picture, keeping every other line
 * exactly. Runs in parallel for every step; stage-builder.ts then keeps only
 * pixels that exist in the finished picture.
 */
export async function eraseParts(finalUrl: string, remove: string[], keep: string[], strict = false): Promise<string> {
  if (MOCK_MODE) {
    await new Promise((r) => setTimeout(r, Number(process.env.MOCK_STEP_MS ?? 0)));
    return finalUrl;
  }
  const prompt =
    `Erase these elements completely from the drawing, leaving plain white paper where they were: ${remove.join("; ")}.` +
    ` Keep these elements exactly as they are, same position, size and line thickness: ${keep.join("; ")}.` +
    ` Do not add, move or redraw anything. Plain white background, black lines only.` +
    (strict ? " IMPORTANT: only remove lines; the remaining lines must stay pixel-identical." : "");
  return edit(finalUrl, prompt);
}

/** First stage: draw the first part on a blank white canvas. */
export async function drawFirstStage(part: string, plan?: DrawingPlan): Promise<string> {
  if (MOCK_MODE) {
    await new Promise((r) => setTimeout(r, Number(process.env.MOCK_STEP_MS ?? 0)));
    return mockImage(part, 1);
  }
  const context = plan
    ? ` This is the first step of a drawing of ${plan.depiction || plan.subject}; draw ONLY this first part, nothing else, at the position and size it will have in the finished picture, leaving empty white space for the parts that are added later.`
    : "";
  return edit(await getBlankCanvas(), `On this blank white paper, draw only: ${part}.${context} ${STYLE}`);
}

export interface PlacementCheck {
  ok: boolean;
  reason: string;
}

/**
 * Vision check: did the new frame add the requested part in a place that makes
 * sense for the planned picture? Catches e.g. "wheels drawn on the wing".
 */
export async function verifyPlacement(prevUrl: string, newUrl: string, part: string, plan?: DrawingPlan): Promise<PlacementCheck> {
  const data = await run<{ output: string }>(models.visionLlm, {
    model: models.llmUnderlying,
    image_urls: [prevUrl, newUrl],
    system_prompt: "You are a strict art director checking a step-by-step line drawing. You answer with JSON only.",
    prompt: `Image 1 is the drawing before this step, image 2 after it.
The finished picture will be: ${plan?.depiction || plan?.subject || "a simple icon"}.
This step had to add: "${part}".
Check image 2 and only reject CLEAR mistakes: the element is missing, it is attached to the wrong part or in an impossible place (e.g. airplane wheels on a wing), or an unrelated object was added.
Be lenient about style, line thickness, exact counts (2 vs 4 strings is fine) and details planned for later steps.
Respond with JSON only: {"ok": true|false, "reason": "<short reason, English>"}`,
  });
  const r = extractJson<{ ok?: boolean; reason?: string }>(data.output);
  return { ok: r.ok !== false, reason: r.reason ?? "" };
}

export interface AddPartResult {
  url: string;
  /** The shipped PNG, so the next step doesn't need to download it again. */
  buffer?: Buffer;
  /** True when every attempt was rejected and the previous frame was kept. */
  skipped?: boolean;
  /** Guard report of the frame that was used (before compositing). */
  report: GuardReport;
  attempts: { model: string; report: GuardReport; placement?: PlacementCheck }[];
}

/**
 * Following stages: add one part onto the previous drawing.
 *
 * Every candidate frame goes through the stroke guard. If the model changed
 * earlier strokes we retry once, then switch to the fallback model. The frame we
 * ship is always the previous image darken-blended over the candidate, so old
 * strokes are kept pixel for pixel no matter what the model did.
 */
export async function addPart(
  previousImageUrl: string,
  part: string,
  step: number,
  opts: { plan?: DrawingPlan; total?: number; prevBuffer?: Buffer } = {},
): Promise<AddPartResult> {
  const { plan, total } = opts;
  const context = plan
    ? ` The finished drawing (after ${total ?? "all"} steps) will be ${plan.depiction || plan.subject}; this is step ${step}, so add ONLY this one element and place it where it belongs in that picture.`
    : "";
  const prompt = `Add only this to the drawing: ${part}.${context} Do not redraw, move, resize or restyle anything that is already on the paper; keep every existing line exactly as it is. ${STYLE}`;
  const strict = `${prompt} IMPORTANT: the existing drawing must stay pixel-identical. Only draw new lines in empty white space.`;
  // Off by default: it added 2–4 s per step. Turn on with PLACEMENT_CHECK=1.
  const verify = process.env.PLACEMENT_CHECK === "1";
  return addPartGuarded(
    previousImageUrl,
    part,
    step,
    (url, model, attempt, feedback) =>
      edit(url, attempt === 0 ? prompt : `${strict}${feedback ? ` A previous try was wrong: ${feedback}. Fix that: put it exactly where it belongs.` : ""}`, model),
    opts.prevBuffer,
    verify ? (prevUrl, candUrl) => verifyPlacement(prevUrl, candUrl, part, plan) : undefined,
  );
}

/** Guarded add with an injectable editor (used by tests and by mock mode). */
export async function addPartGuarded(
  previousImageUrl: string,
  part: string,
  step: number,
  editor: (url: string, model: string, attempt: number, feedback?: string) => Promise<string>,
  prevBuffer?: Buffer,
  /** Optional semantic check (vision LLM) for frames that already passed the stroke guard. */
  verifier?: (prevUrl: string, candidateUrl: string) => Promise<PlacementCheck>,
): Promise<AddPartResult> {
  if (MOCK_MODE && !process.env.STROKE_GUARD_TEST) {
    const ok = { preserved: 1, added: 1, ok: true };
    await new Promise((r) => setTimeout(r, Number(process.env.MOCK_STEP_MS ?? 0)));
    return { url: mockImage(part, step), report: ok, attempts: [] };
  }
  const prev = prevBuffer ?? (await fetchImage(previousImageUrl));
  const plan = [models.edit, models.edit, models.editFallback];
  const attempts: AddPartResult["attempts"] = [];
  let best: { buf: Buffer; url: string; report: GuardReport; placement?: PlacementCheck } | null = null;
  let feedback: string | undefined;

  for (const [attempt, model] of plan.entries()) {
    let buf: Buffer;
    let candUrl: string;
    try {
      candUrl = await editor(previousImageUrl, model, attempt, feedback);
      buf = await fetchImage(candUrl);
    } catch (err) {
      console.warn(`[stroke-guard] ${model} failed:`, (err as Error).message);
      continue;
    }
    const report = await checkFrame(prev, buf);
    let placement: PlacementCheck | undefined;
    // Only frames that kept the old strokes get the (slower) placement check.
    if (report.ok && verifier) {
      placement = await verifier(previousImageUrl, candUrl).catch((err) => {
        console.warn("[placement] check failed, accepting frame:", (err as Error).message);
        return { ok: true, reason: "check unavailable" };
      });
      if (!placement.ok) feedback = placement.reason;
    }
    const accepted = report.ok && (placement?.ok ?? true);
    attempts.push({ model, report, placement });
    console.log(
      `[stroke-guard] step ${step} ${model}: preserved ${(report.preserved * 100).toFixed(1)}% added ${(report.added * 100).toFixed(2)}%` +
        `${placement ? ` placement ${placement.ok ? "ok" : `WRONG (${placement.reason})`}` : ""} ${accepted ? "OK" : "REJECTED"}`,
    );
    // Prefer frames that pass the stroke guard; among them, ones with correct placement.
    const rank = (r: GuardReport, p?: PlacementCheck) => score(r) + (r.ok ? 1 : 0) + (p?.ok ?? true ? 0.5 : 0);
    if (!best || rank(report, placement) > rank(best.report, best.placement)) best = { buf, url: candUrl, report, placement };
    if (accepted) break;
    if (report.preserved >= 0.99 && report.added < MIN_ADDED_SHARE) {
      // The model returned the drawing unchanged (tiny parts like "two dots"). Retrying
      // rarely helps and costs 10–20 s each; keep the frame and carry the part forward.
      console.warn(`[stroke-guard] step ${step}: nothing added, not retrying`);
      return { url: previousImageUrl, buffer: prev, report, attempts, skipped: true };
    }
  }
  if (!best) throw new Error("Çizim adımı üretilemedi");

  if (!best.report.ok && best.report.preserved < 0.75) {
    // Every attempt redrew the picture. Compositing that would leave ghost copies of
    // moved shapes (the incoherent "üniversite" frames), so keep the previous frame.
    console.warn(`[stroke-guard] step ${step}: all attempts redrew the drawing, keeping previous frame`);
    return { url: previousImageUrl, buffer: prev, report: best.report, attempts, skipped: true };
  }
  if (best.report.ok && best.report.preserved >= 0.995) {
    // Model kept (practically) every old line: use its frame as is and skip the
    // composite + upload round trip (~1–2 s).
    return { url: best.url, buffer: best.buf, report: best.report, attempts };
  }
  const composed = await composeKeepingStrokes(prev, best.buf);
  return { url: await storeImage(composed), buffer: composed, report: best.report, attempts };
}

const score = (r: GuardReport) => r.preserved + (r.added > 0 ? 0.01 : 0);

/** Upload a PNG to fal storage (live) or inline it as a data URL (tests / mock). */
export async function storePng(png: Buffer): Promise<string> {
  return storeImage(png);
}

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

/**
 * Hot/cold: how close a wrong guess is in meaning to the secret word, 0..100.
 * Earlier guesses and their scores are passed along so the scale stays consistent
 * and "warmer / colder than before" means something.
 */
export async function guessHeat(word: string, guess: string, earlier: { text: string; heat: number }[] = []): Promise<number> {
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
  if (MOCK_MODE) {
    // Offline stand-in: shared letter pairs (no meaning involved).
    const grams = (t: string) => new Set(Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2)));
    const a = grams(word.toLocaleLowerCase("tr"));
    const b = grams(guess.toLocaleLowerCase("tr"));
    const shared = [...a].filter((g) => b.has(g)).length;
    return clamp((200 * shared) / Math.max(1, a.size + b.size));
  }
  const history = earlier.length
    ? `\nEarlier guesses and the scores they got (stay consistent with them):\n${earlier.slice(-6).map((g) => `- "${g.text}": ${g.heat}`).join("\n")}`
    : "";
  const out = await llm(
    `Secret word: "${word}"${history}\nNew guess: "${guess}"\nScore the new guess.`,
    `You are the hot/cold judge of a drawing guessing game (words are usually Turkish). Score from 0 to 100 how close the guess is IN MEANING to the secret word:
95 = the same thing (synonym, or an obvious misspelling of the secret word); 75-90 = a very close relative (same narrow kind, e.g. "kaplan" for "aslan", "motosiklet" for "bisiklet");
45-70 = same broad category or strongly associated (e.g. "köpek" for "aslan", "tekerlek" for "bisiklet"); 15-40 = only a loose link; 0-10 = unrelated or nonsense.
Judge meaning, not spelling or word length. Answer with JSON only: {"score": <number>}`,
  );
  const score = Number(extractJson<{ score?: number }>(out).score);
  if (!Number.isFinite(score)) throw new Error(`No heat score for "${guess}"`);
  return clamp(score);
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
