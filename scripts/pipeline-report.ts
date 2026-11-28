/**
 * Runs the real generation pipeline for word pairs (like the two boards of a duel)
 * and writes .logs/pipeline-report.json with timings, attempts and small frames.
 *   npx tsx scripts/pipeline-report.ts uçak gitar kaplumbağa şemsiye
 */
import nextEnv from "@next/env";
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

nextEnv.loadEnvConfig(process.cwd(), true);
process.env.SAVE_FRAMES = "0";
const { DrawingJob } = await import("../src/server/drawing-job");
const { fetchImage } = await import("../src/server/stroke-guard");
const fal = await import("../src/server/fal");
if (fal.MOCK_MODE) throw new Error("Needs FAL_KEY");

const words = process.argv.slice(2).length ? process.argv.slice(2) : ["uçak", "gitar", "kaplumbağa", "şemsiye"];
const STAGES = 5;

async function thumb(url: string): Promise<string> {
  const jpg = await sharp(await fetchImage(url)).flatten({ background: "#fff" }).resize(220, 220, { fit: "contain", background: "#fff" }).jpeg({ quality: 70 }).toBuffer();
  return `data:image/jpeg;base64,${jpg.toString("base64")}`;
}

const results: unknown[] = [];
for (let i = 0; i < words.length; i += 2) {
  const pair = words.slice(i, i + 2);
  const jobs = pair.map((w) => new DrawingJob(w, STAGES));
  await Promise.all(jobs.map((j) => new Promise<void>((res) => { const t = setInterval(() => { if (j.done) { clearInterval(t); res(); } }, 200); })));
  for (const j of jobs) {
    const tl = j.timeline;
    console.log(`${j.word}: ready ${((tl.readyMs ?? 0) / 1000).toFixed(1)}s error=${j.error}`);
    results.push({
      word: j.word,
      pairedWith: pair.filter((w) => w !== j.word),
      error: j.error,
      plan: j.plan,
      timeline: {
        ...tl,
        steps: await Promise.all(
          tl.steps.map(async (s) => ({ ...s, thumb: s.url ? await thumb(s.url) : null, attempts: s.attempts.map((a) => ({ kept: a.kept, ms: a.ms })) })),
        ),
      },
    });
  }
}
await mkdir(".logs", { recursive: true });
await writeFile(".logs/pipeline-report.json", JSON.stringify({ generatedAt: new Date().toISOString(), stages: STAGES, results }, null, 2));
console.log("wrote .logs/pipeline-report.json");
process.exit(0);
