#!/usr/bin/env node
/**
 * Detay Merdiveni prompt denemesi.
 *
 *   FAL_KEY=... node ladder.mjs <model-key> <kelime> [<kelime> ...]
 *   model-key: gpt | banana
 *
 * Her kelime için: sanat yönetmeni LLM'i 5 round'luk plan çıkarır, sonra
 * R1 boş tuvale, R2..R5 önceki görselin üstüne edit edilir.
 * Çıktı: out/<model>/<kelime>/{plan.json, r1.png..r5.png, timings.json}
 */
import { mkdir, writeFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import { pathToFileURL } from "node:url";

const KEY = process.env.FAL_KEY || "proxy-injected"; // bulutta proxy gerçek anahtarı ekler
const QUEUE = "https://queue.fal.run";

export const EDIT_MODELS = {
  gpt: { id: "openai/gpt-image-2.6/sunburst/edit", extra: { quality: "low" } },
  banana: { id: "google/nano-banana-2.1/edit", extra: {} },
};

/* ------------------------------ fal queue ------------------------------- */

export async function falRun(model, input) {
  const headers = { "Content-Type": "application/json", Authorization: `Key ${KEY}` };
  const sub = await fetch(`${QUEUE}/${model}`, { method: "POST", headers, body: JSON.stringify(input) });
  if (!sub.ok) throw new Error(`${model} submit ${sub.status}: ${await sub.text()}`);
  const { status_url, response_url } = await sub.json();
  for (;;) {
    await new Promise((r) => setTimeout(r, 700));
    const st = await (await fetch(status_url, { headers })).json();
    if (st.status === "COMPLETED") break;
    if (st.status && !["IN_QUEUE", "IN_PROGRESS"].includes(st.status)) throw new Error(`${model}: ${JSON.stringify(st)}`);
  }
  const res = await fetch(response_url, { headers });
  if (!res.ok) throw new Error(`${model} result ${res.status}: ${await res.text()}`);
  return res.json();
}

/* ---------------------------- blank canvas ------------------------------ */

export function whitePngDataUri(size = 1024) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3, 255)]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

/* ---------------------------- art director ------------------------------ */

const DIRECTOR_SYSTEM =
  "You are the art director of a Pictionary-style guessing game. You always answer with a single JSON object, no prose.";

function directorPrompt(word) {
  return `Secret word: "${word}" (may be Turkish; translate to English first).
The AI will draw ONE evolving image over 5 rounds. Each round adds to the previous image and makes the word EASIER to guess.
Round 1 must be hard: one object ASSOCIATED with the word, never the word itself.
Round rules (fixed by the game):
- R1 line art: one associated object, thin black outlines only.
- R2 shading: add grey shading/volume, plus ONE more associated object.
- R3 environment: add the surrounding place/background that hints at the word.
- R4 color: color the whole scene; say which key colors to use.
- R5 pointing: a red circle + arrow on the most revealing spot, and a magnified inset showing a telling detail.
Never use text, letters, numbers, logos or signs in any step.
Return JSON: {"english":"...","r1":"<object to draw>","r2":"<object to add>","r3":"<environment to add>","r4":"<coloring instructions>","r5_target":"<what to circle>","r5_detail":"<close-up detail for the inset>"}`;
}

export async function planFor(word) {
  const data = await falRun("openrouter/router", {
    model: "google/gemini-2.5-flash",
    system_prompt: DIRECTOR_SYSTEM,
    prompt: directorPrompt(word),
  });
  const m = data.output.match(/\{[\s\S]*\}/);
  if (!m) throw new Error(`LLM JSON yok: ${data.output}`);
  return JSON.parse(m[0]);
}

/* --------------------------- round templates ---------------------------- */

export const NO_TEXT = "Absolutely no text, letters, numbers, logos or signs anywhere.";

export const ROUNDS = [
  (p) => `On this blank white paper draw ONLY: ${p.r1}. Simple thin black pen line art, outlines only, no shading, no color, no background, centered, medium size. ${NO_TEXT}`,
  (p) => `Keep every existing line exactly as it is, same position. Add soft grey pencil shading and volume to what is drawn, and add: ${p.r2}, in the same black-and-white pencil style. Still no color and no background. ${NO_TEXT}`,
  (p) => `Keep everything already drawn exactly in place. Add the surrounding environment and background: ${p.r3}. Same black-and-white shaded pencil style, no color yet. ${NO_TEXT}`,
  (p) => `Keep the composition and every object exactly in place. Now color the entire scene: ${p.r4}. Keep the hand-drawn look. ${NO_TEXT}`,
  (p) => `Keep the colored scene exactly as it is. Draw a thick red circle around ${p.r5_target} with a red arrow pointing at it, and add a round magnified inset bubble in the top-right corner showing a close-up of ${p.r5_detail}. ${NO_TEXT}`,
];

/* --------------------------------- main --------------------------------- */

async function runWord(modelKey, word) {
  const model = EDIT_MODELS[modelKey];
  const dir = new URL(`./out/${modelKey}/${word.replace(/\s+/g, "-")}/`, import.meta.url);
  await mkdir(dir, { recursive: true });
  const timings = {};

  let t = Date.now();
  const plan = await planFor(word);
  timings.plan = Date.now() - t;
  await writeFile(new URL("plan.json", dir), JSON.stringify(plan, null, 2));
  console.log(`[${modelKey}/${word}] plan`, plan);

  let image = whitePngDataUri();
  const urls = [];
  for (let i = 0; i < ROUNDS.length; i++) {
    t = Date.now();
    const out = await falRun(model.id, {
      image_urls: [image],
      prompt: ROUNDS[i](plan),
      num_images: 1,
      output_format: "png",
      ...model.extra,
    });
    image = out.images[0].url;
    urls.push(image);
    timings[`r${i + 1}`] = Date.now() - t;
    const png = Buffer.from(await (await fetch(image)).arrayBuffer());
    await writeFile(new URL(`r${i + 1}.png`, dir), png);
    console.log(`[${modelKey}/${word}] r${i + 1} ${timings[`r${i + 1}`]}ms`);
  }
  await writeFile(new URL("timings.json", dir), JSON.stringify({ timings, urls }, null, 2));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
const [modelKey, ...words] = process.argv.slice(2);
if (!EDIT_MODELS[modelKey] || words.length === 0) {
  console.error("Kullanım: node ladder.mjs <gpt|banana> <kelime> [...]");
  process.exit(1);
}
const results = await Promise.allSettled(words.map((w) => runWord(modelKey, w)));
results.forEach((r, i) => r.status === "rejected" && console.error(`[${modelKey}/${words[i]}] HATA`, r.reason));
}
