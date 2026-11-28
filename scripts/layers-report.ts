/**
 * Live check of the layers pipeline (needs FAL_KEY): runs real DrawingJobs and
 * writes a contact sheet (color picture + every stage) and the timings.
 *   npx tsx scripts/layers-report.ts uçak kedi bisiklet
 *   STAGES=6 npx tsx scripts/layers-report.ts zürafa
 * Output: .logs/layers/sheet.jpg and .logs/layers/report.json
 */
import nextEnv from "@next/env";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import sharp, { type OverlayOptions } from "sharp";

nextEnv.loadEnvConfig(process.cwd(), true);
const { DrawingJob } = await import("../src/server/drawing-job");
const { fetchImage } = await import("../src/server/stroke-guard");
const fal = await import("../src/server/fal");
if (fal.MOCK_MODE) throw new Error("Needs FAL_KEY");

const words = process.argv.slice(2).length ? process.argv.slice(2) : ["uçak", "kedi", "bisiklet", "gitar"];
const STAGES = Number(process.env.STAGES ?? 5);
const CELL = 220;

const t0 = Date.now();
const jobs = words.map((w) => new DrawingJob(w, STAGES));
await Promise.all(jobs.map((j) => new Promise<void>((res) => { const off = j.onUpdate(() => { if (j.done) { off(); res(); } }); })));

const cell = async (buf: Buffer) =>
  sharp(buf).flatten({ background: "#fff" }).resize(CELL - 4, CELL - 4, { fit: "contain", background: "#fff" }).extend({ top: 2, bottom: 2, left: 2, right: 2, background: "#999" }).png().toBuffer();
const frameDirs = (await readdir(".logs/frames").catch(() => [])).sort();
const comps: OverlayOptions[] = [];
const report: unknown[] = [];
for (const [r, job] of jobs.entries()) {
  report.push({ word: job.word, error: job.error, plan: job.plan, planMs: job.timeline.planMs, drawMs: job.timeline.final ? job.timeline.final.endMs - job.timeline.final.startMs : null, uploadMs: job.timeline.buildMs, readyMs: job.timeline.readyMs, ink: job.timeline.steps.map((s) => s?.inkShare) });
  console.log(`${job.word}: ${job.error ?? `ready ${(job.timeline.readyMs! / 1000).toFixed(1)}s (plan ${(job.timeline.planMs! / 1000).toFixed(1)}s)`} | ${job.plan?.parts.join(" → ")}`);
  if (job.error) continue;
  const dir = frameDirs.filter((d) => d.endsWith(`-${job.word.replace(/\s+/g, "-")}`)).pop();
  const color = dir ? await readFile(`.logs/frames/${dir}/color.png`).catch(() => null) : null;
  const bufs = [...(color ? [color] : []), ...(await Promise.all(job.stages.map((s) => fetchImage(s.imageUrl!))))];
  for (const [c, b] of bufs.entries()) comps.push({ input: await cell(b), left: c * CELL, top: r * CELL });
}
await mkdir(".logs/layers", { recursive: true });
await sharp({ create: { width: (STAGES + 1) * CELL, height: jobs.length * CELL, channels: 3, background: "#fff" } }).composite(comps).jpeg({ quality: 88 }).toFile(".logs/layers/sheet.jpg");
await writeFile(".logs/layers/report.json", JSON.stringify({ totalMs: Date.now() - t0, report }, null, 2));
console.log(`.logs/layers/sheet.jpg (${((Date.now() - t0) / 1000).toFixed(1)}s total)`);
process.exit(0);
