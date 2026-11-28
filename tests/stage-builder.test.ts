/** "Final first" stage builder: stages are nested subsets of the finished picture. */
import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { buildStages, keptShare } from "../src/server/stage-builder";
import { CIRCLE, EARS, drawing } from "./helpers";

const WHISKERS = `<path d="M300 460 H420 M604 460 H724"/>`;

async function inkPixels(png: Buffer): Promise<Set<number>> {
  const { data } = await sharp(png).grayscale().raw().toBuffer({ resolveWithObject: true });
  const s = new Set<number>();
  for (let i = 0; i < data.length; i++) if (data[i] < 170) s.add(i);
  return s;
}

test("stages are nested and made only of the finished picture's pixels", async () => {
  const final = await drawing(CIRCLE + EARS + WHISKERS);
  // erase results as a model might return them: slightly shifted, with an invented line
  const e1 = await drawing(`<circle cx="514" cy="421" r="200"/><path d="M100 900 H900"/>`); // circle only (+junk)
  const e2 = await drawing(CIRCLE + EARS); // circle + ears
  const { pngs, stats } = await buildStages(final, [e1, e2]);
  assert.equal(pngs.length, 3);

  const [s1, s2, s3] = await Promise.all(pngs.map(inkPixels));
  const f = await inkPixels(final);
  for (const i of s1) assert.ok(s2.has(i), "stage 1 ⊆ stage 2");
  for (const i of s2) assert.ok(s3.has(i), "stage 2 ⊆ stage 3");
  for (const i of s3) assert.ok(f.has(i), "stage 3 ⊆ final");
  assert.equal(stats[2].inkShare, 1);
  assert.ok(stats[0].inkShare > 0.4 && stats[0].inkShare < stats[1].inkShare, JSON.stringify(stats));
  assert.ok(stats[1].inkShare < 0.99);
});

test("invented strokes from the erase step are dropped", async () => {
  const final = await drawing(CIRCLE);
  const junk = await drawing(CIRCLE + `<path d="M100 900 H900"/>`);
  const { pngs } = await buildStages(final, [junk]);
  const s1 = await inkPixels(pngs[0]);
  const f = await inkPixels(final);
  for (const i of s1) assert.ok(f.has(i));
});

test("a missing erase result repeats the next stage instead of failing", async () => {
  const final = await drawing(CIRCLE + EARS);
  const { stats } = await buildStages(final, [null, await drawing(CIRCLE)]);
  assert.ok(stats[0].inkShare > 0 && stats[0].inkShare === stats[1].inkShare);
});

test("keptShare tells an empty or unchanged erase result apart", async () => {
  const final = await drawing(CIRCLE + EARS);
  assert.ok((await keptShare(final, await drawing(""))) < 0.02);
  assert.ok((await keptShare(final, final)) > 0.97);
  const k = await keptShare(final, await drawing(CIRCLE));
  assert.ok(k > 0.4 && k < 0.97, String(k));
});
