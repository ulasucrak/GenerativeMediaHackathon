/**
 * Benchmark edit models for the additive (step-by-step) chain.
 *   npx tsx scripts/bench-edit-models.ts gitar
 * For each model: draws the same 5-part plan step by step from a blank canvas,
 * measures pure model latency per step and how well earlier strokes survive.
 * Writes .logs/bench/<model>.png contact sheets and .logs/bench/results.json.
 */
import nextEnv from "@next/env";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import sharp from "sharp";

nextEnv.loadEnvConfig(process.cwd(), true);
const { fal } = await import("@fal-ai/client");
fal.config({ credentials: process.env.FAL_KEY });
const f = await import("../src/server/fal");
const { checkFrame, fetchImage } = await import("../src/server/stroke-guard");

const word = process.argv[2] ?? "gitar";
const STYLE = "Simple hand-drawn doodle with thick black marker lines on plain white paper, minimal, no shading, no color. Draw nothing else: no people, no text, no letters.";

type Builder = (img: string, prompt: string) => Record<string, unknown>;
const MODELS: Record<string, { id: string; input: Builder; out?: (d: any) => string }> = {
  "gpt-image low": { id: "openai/gpt-image-2.6/sunburst/edit", input: (i, p) => ({ image_urls: [i], prompt: p, quality: "low", output_format: "png" }) },
  "gpt-image low+fast reasoning": { id: "openai/gpt-image-2.6/sunburst/edit", input: (i, p) => ({ image_urls: [i], prompt: p, quality: "low", reasoning_effort: "low", output_format: "png" }) },
  "nano-banana-2 0.5K": { id: "fal-ai/nano-banana-2/edit", input: (i, p) => ({ image_urls: [i], prompt: p, resolution: "0.5K", output_format: "png" }) },
  "nano-banana": { id: "fal-ai/nano-banana/edit", input: (i, p) => ({ image_urls: [i], prompt: p, output_format: "png" }) },
  "flux-kontext dev": { id: "fal-ai/flux-kontext/dev", input: (i, p) => ({ image_url: i, prompt: p, num_inference_steps: 20, output_format: "png" }) },
  "qwen-image-edit high": { id: "fal-ai/qwen-image-edit", input: (i, p) => ({ image_url: i, prompt: p, acceleration: "high", num_inference_steps: 20, output_format: "png" }) },
  "flux-2 edit high": { id: "fal-ai/flux-2/edit", input: (i, p) => ({ image_urls: [i], prompt: p, acceleration: "high", output_format: "png" }) },
  "seedream v4 edit": { id: "fal-ai/bytedance/seedream/v4/edit", input: (i, p) => ({ image_urls: [i], prompt: p, image_size: { width: 1024, height: 1024 } }) },
};

const plan = await f.planDrawing(word, 5);
console.log(plan.depiction, "\n ", plan.parts.join("\n  "));
const blank = await fal.storage.upload(new Blob([await readFile("src/server/assets/blank-canvas.png")], { type: "image/png" }));
await mkdir(".logs/bench", { recursive: true });

const results = await Promise.all(
  Object.entries(MODELS).map(async ([name, m]) => {
    const steps: { ms: number; preserved?: number; added?: number; url?: string; error?: string }[] = [];
    let url = blank;
    let prevBuf: Buffer | null = null;
    const frames: Buffer[] = [];
    for (let i = 0; i < plan.parts.length; i++) {
      const part = plan.parts[i];
      const prompt =
        i === 0
          ? `On this blank white paper, draw only: ${part}. Leave empty space for parts added later. ${STYLE}`
          : `Add only this to the drawing: ${part}. Do not redraw, move or restyle anything already on the paper; keep every existing line exactly as it is. ${STYLE}`;
      const t = Date.now();
      try {
        const r = await fal.subscribe(m.id, { input: m.input(url, prompt) });
        const ms = Date.now() - t;
        const out = (r.data as any).images[0].url as string;
        const buf = await fetchImage(out);
        const rep = prevBuf ? await checkFrame(prevBuf, buf) : undefined;
        steps.push({ ms, preserved: rep?.preserved, added: rep?.added, url: out });
        frames.push(buf);
        prevBuf = buf;
        url = out;
      } catch (e) {
        steps.push({ ms: Date.now() - t, error: (e as Error).message.slice(0, 120) });
        break;
      }
    }
    if (frames.length) {
      const T = 200;
      const tiles = await Promise.all(frames.map((b) => sharp(b).flatten({ background: "#fff" }).resize(T, T, { fit: "contain", background: "#fff" }).png().toBuffer()));
      await sharp({ create: { width: T * 5, height: T, channels: 3, background: "#fff" } })
        .composite(tiles.map((input, i) => ({ input, left: i * T, top: 0 })))
        .png()
        .toFile(`.logs/bench/${name.replace(/[^a-z0-9]+/gi, "-")}.png`);
    }
    const ok = steps.filter((s) => !s.error);
    const avg = ok.length ? ok.reduce((a, s) => a + s.ms, 0) / ok.length : 0;
    const minPres = Math.min(...ok.filter((s) => s.preserved !== undefined).map((s) => s.preserved!));
    console.log(`${name.padEnd(28)} avg ${(avg / 1000).toFixed(1)}s  steps ${ok.map((s) => (s.ms / 1000).toFixed(1)).join(" ")}  min preserved ${(minPres * 100).toFixed(1)}%  ${steps.find((s) => s.error)?.error ?? ""}`);
    return { name, model: m.id, steps, avgMs: avg, minPreserved: minPres };
  }),
);
await writeFile(".logs/bench/results.json", JSON.stringify({ word, plan, results }, null, 2));
process.exit(0);
