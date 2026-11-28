/**
 * Live stroke-guard test with real fal models (costs a little credit).
 *   npm run test:live-guard -- kedi bisiklet "deniz feneri"
 *
 * For each word: LLM splits it into parts, stage 1 is drawn, then every next part
 * goes through addPart (guard + retry + fallback + composite). Reports the raw
 * model preservation per attempt and verifies that every shipped frame keeps
 * 100% of the previous frame's ink at zero tolerance. Writes a contact sheet
 * per word to .logs/guard-test/.
 */
import nextEnv from "@next/env";
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

nextEnv.loadEnvConfig(process.cwd(), true);
const fal = await import("../src/server/fal");
const { compareMasks, inkMask, fetchImage } = await import("../src/server/stroke-guard");

if (fal.MOCK_MODE) throw new Error("Needs FAL_KEY (and FAL_MOCK unset)");

const words = process.argv.slice(2).length ? process.argv.slice(2) : ["kedi", "bisiklet", "deniz feneri", "şemsiye"];
const STEPS = Number(process.env.STAGES_PER_WORD ?? 5);
const outDir = ".logs/guard-test";
await mkdir(outDir, { recursive: true });

interface Row { word: string; step: number; part: string; attempts: string; rawPreserved: number; shippedPreserved: number; secs: number }
const rows: Row[] = [];

for (const word of words) {
  const plan = await fal.planDrawing(word, STEPS);
  const parts = plan.parts;
  console.log(`\n${word}: ${plan.depiction}\n  ${parts.join("\n  ")}`);
  const frames: Buffer[] = [];
  let url = await fal.drawFirstStage(parts[0], plan);
  frames.push(await fetchImage(url));
  let carried: string | null = null;
  for (let i = 1; i < parts.length; i++) {
    const t = Date.now();
    const part: string = carried ? `${carried}; and ${parts[i]}` : parts[i];
    const res = await fal.addPart(url, part, i + 1, { plan, total: parts.length, prevBuffer: frames[i - 1] });
    carried = res.skipped ? part : null;
    const shipped = await fetchImage(res.url);
    const exact = compareMasks(await inkMask(frames[i - 1]), await inkMask(shipped), 0).preserved;
    rows.push({
      word,
      step: i + 1,
      part: parts[i],
      attempts: res.attempts.map((a) => `${a.model.split("/").slice(-2).join("/")}:${(a.report.preserved * 100).toFixed(1)}%${a.report.ok ? "✓" : "✗"}`).join("  "),
      rawPreserved: res.report.preserved,
      shippedPreserved: exact,
      secs: (Date.now() - t) / 1000,
    });
    console.log(rows.at(-1));
    frames.push(shipped);
    url = res.url;
  }
  // contact sheet
  const tile = 256;
  const tiles = await Promise.all(frames.map((f) => sharp(f).resize(tile, tile, { fit: "contain", background: "#fff" }).png().toBuffer()));
  const sheet = await sharp({ create: { width: tile * tiles.length, height: tile, channels: 3, background: "#ffffff" } })
    .composite(tiles.map((input, i) => ({ input, left: i * tile, top: 0 })))
    .png()
    .toBuffer();
  await writeFile(`${outDir}/${word.replace(/\s+/g, "-")}.png`, sheet);
}

console.log("\nword | step | attempts (raw model preservation) | shipped keeps old ink");
for (const r of rows) console.log(`${r.word} | ${r.step} | ${r.attempts} | ${(r.shippedPreserved * 100).toFixed(2)}% | ${r.secs.toFixed(1)}s`);
const allKept = rows.every((r) => r.shippedPreserved === 1);
const firstTry = rows.filter((r) => r.attempts.split("  ")[0].endsWith("✓")).length;
console.log(`\nshipped frames keeping 100% of previous ink: ${rows.filter((r) => r.shippedPreserved === 1).length}/${rows.length}`);
console.log(`accepted on first try: ${firstTry}/${rows.length}`);
process.exit(allKept ? 0 : 1);
