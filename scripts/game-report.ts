/**
 * Plays real duels without players (live fal) and records what a player would see:
 * when each drawing step was generated vs. when it was revealed, initial wait, any
 * wait between steps, and whether an AI can already guess the word at each step.
 *   npx tsx scripts/game-report.ts uçak gitar kaplumbağa şemsiye
 * Writes .logs/game-report.json
 */
import nextEnv from "@next/env";
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

nextEnv.loadEnvConfig(process.cwd(), true);
process.env.SAVE_FRAMES = "0";
const { DrawingJob } = await import("../src/server/drawing-job");
const { RoundEngine } = await import("../src/server/round-engine");
const { fetchImage } = await import("../src/server/stroke-guard");
const fal = await import("../src/server/fal");
const { fal: client } = await import("@fal-ai/client");
if (fal.MOCK_MODE) throw new Error("Needs FAL_KEY");

const words = process.argv.slice(2).length ? process.argv.slice(2) : ["uçak", "gitar", "kaplumbağa", "şemsiye", "bisiklet", "kedi"];
const STEP_S = Number(process.env.STEP_S ?? 10);
const STAGES = 5;

async function thumb(url: string) {
  const jpg = await sharp(await fetchImage(url)).flatten({ background: "#fff" }).resize(220, 220, { fit: "contain", background: "#fff" }).jpeg({ quality: 70 }).toBuffer();
  return `data:image/jpeg;base64,${jpg.toString("base64")}`;
}

async function aiGuess(url: string): Promise<string> {
  try {
    const r = await client.subscribe("openrouter/router/vision", {
      input: { model: "google/gemini-2.5-flash", image_urls: [url], prompt: "This is a step of a drawing guessing game. What object is this drawing? Answer with ONE Turkish word, or 'bilmiyorum' if it is too ambiguous to tell." },
    });
    return String((r.data as any).output).trim().split(/\s+/)[0].replace(/[^\p{L}]/gu, "").toLocaleLowerCase("tr");
  } catch {
    return "?";
  }
}

const duels: unknown[] = [];
for (let i = 0; i < words.length; i += 2) {
  const [a, b] = words.slice(i, i + 2);
  const t0 = Date.now();
  const jobs = [new DrawingJob(a, STAGES), new DrawingJob(b, STAGES)];
  const reveals: { step: number; atMs: number }[] = [];
  let last = 0;
  const engine = new RoundEngine(
    "duel",
    [
      { ownerId: "A", word: a, guesserIds: ["B"], job: jobs[0] },
      { ownerId: "B", word: b, guesserIds: ["A"], job: jobs[1] },
    ],
    {
      onChange: () => {
        const rc = engine.publicBoards()[0]?.revealedCount ?? 0;
        if (rc > last) {
          last = rc;
          reveals.push({ step: rc, atMs: Date.now() - t0 });
        }
      },
      onLog: () => {},
      onScore: () => {},
    },
    { stages: STAGES, stepSeconds: STEP_S },
  );
  // Host presses "start" right after both words are picked (worst case).
  await engine.start();
  await new Promise<void>((res) => { const t = setInterval(() => { if (engine.phase === "finished") { clearInterval(t); res(); } }, 200); });
  const boards = await Promise.all(
    jobs.map(async (j) => ({
      word: j.word,
      plan: j.plan,
      error: j.error,
      steps: await Promise.all(
        j.timeline.steps.map(async (s) => ({
          index: s.index, part: s.part, startMs: s.startMs, endMs: s.endMs, attempts: s.attempts.length,
          thumb: s.url ? await thumb(s.url) : null,
          aiGuess: s.url ? await aiGuess(s.url) : null,
        })),
      ),
    })),
  );
  const startMs = reveals[0]?.atMs ?? 0;
  const gaps = reveals.slice(1).map((r, k) => r.atMs - reveals[k].atMs);
  console.log(`${a} vs ${b}: first reveal ${(startMs / 1000).toFixed(1)}s, gaps ${gaps.map((g) => (g / 1000).toFixed(1)).join(" ")}s`);
  for (const bd of boards) console.log(`  ${bd.word}: ready ${bd.steps.map((s) => (s.endMs / 1000).toFixed(1)).join(" ")} | AI: ${bd.steps.map((s) => s.aiGuess).join(", ")}`);
  duels.push({ words: [a, b], stepSeconds: STEP_S, reveals, boards });
  engine.dispose();
}
await mkdir(".logs", { recursive: true });
await writeFile(".logs/game-report.json", JSON.stringify({ generatedAt: new Date().toISOString(), stepSeconds: STEP_S, duels }, null, 2));
console.log("wrote .logs/game-report.json");
process.exit(0);
