#!/usr/bin/env node
/**
 * "Geri sadeleştirme" denemesi: önce tam renkli final sahne (R4) üretilir,
 * sonra R1..R3 ve R5 bu sahneden PARALEL edit edilir. Tutarlılık + hız testi.
 *   node reverse.mjs <gpt|banana> <kelime> [...]
 * Çıktı: out/rev-<model>/<kelime>/
 */
import { mkdir, writeFile } from "node:fs/promises";
import { falRun, whitePngDataUri, planFor, EDIT_MODELS, NO_TEXT } from "./ladder.mjs";

const BASE = (p) => `On this blank white paper draw a hand-drawn, fully colored illustration of: ${p.r1} and ${p.r2}, set in ${p.r3}. Coloring: ${p.r4}. ${NO_TEXT}`;
const DERIVED = {
  r1: (p) => `Turn this into a minimal sketch: keep ONLY ${p.r1}, exactly in its current position and size, as thin black pen outlines on plain white paper. Remove everything else, no shading, no color, no background. ${NO_TEXT}`,
  r2: (p) => `Keep ONLY ${p.r1} and ${p.r2}, exactly in their current positions, as a black-and-white pencil drawing with soft grey shading on plain white paper. Remove the background and environment entirely, no color. ${NO_TEXT}`,
  r3: () => `Convert this exact image into a black-and-white pencil drawing with grey shading. Keep every object and the background exactly in place, remove all color. ${NO_TEXT}`,
  r5: (p) => `Keep this image exactly. Draw a thick red circle around ${p.r5_target} with a red arrow pointing at it, and add a round magnified inset bubble in the top-right corner showing a close-up of ${p.r5_detail}. ${NO_TEXT}`,
};

async function edit(model, image, prompt) {
  const out = await falRun(model.id, { image_urls: [image], prompt, num_images: 1, output_format: "png", ...model.extra });
  return out.images[0].url;
}
async function save(dir, name, url) {
  await writeFile(new URL(name, dir), Buffer.from(await (await fetch(url)).arrayBuffer()));
}

async function runWord(modelKey, word) {
  const model = EDIT_MODELS[modelKey];
  const dir = new URL(`./out/rev-${modelKey}/${word.replace(/\s+/g, "-")}/`, import.meta.url);
  await mkdir(dir, { recursive: true });
  const t0 = Date.now();
  const timings = {};
  const plan = await planFor(word);
  timings.plan = Date.now() - t0;
  await writeFile(new URL("plan.json", dir), JSON.stringify(plan, null, 2));
  const base = await edit(model, whitePngDataUri(), BASE(plan));
  timings.r4 = Date.now() - t0;
  await save(dir, "r4.png", base);
  await Promise.all(Object.entries(DERIVED).map(async ([k, fn]) => {
    const url = await edit(model, base, fn(plan));
    timings[k] = Date.now() - t0; // kilitten itibaren hazır olma anı
    await save(dir, `${k}.png`, url);
  }));
  await writeFile(new URL("timings.json", dir), JSON.stringify({ timings }, null, 2));
  console.log(`[rev-${modelKey}/${word}]`, timings);
}

const [modelKey, ...words] = process.argv.slice(2);
const res = await Promise.allSettled(words.map((w) => runWord(modelKey, w)));
res.forEach((r, i) => r.status === "rejected" && console.error(`[rev/${words[i]}] HATA`, r.reason));
