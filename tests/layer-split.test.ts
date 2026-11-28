/** Layers pipeline: a color-coded drawing is cut into nested, black stages. */
import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { buildLayerStages, splitLayers } from "../src/server/layer-split";

/** A color-coded doodle as an image model would return it (off-palette hues, anti-aliased, touching lines). */
async function colored(inner: string, size = 1024): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="#fff"/><g fill="none" stroke-width="14" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

// A "car": wheels (red), window (blue), bumper line (green), body (orange), roof (purple). Hues are deliberately a bit off.
const WHEELS = `<g stroke="#e8262b"><circle cx="330" cy="700" r="70"/><circle cx="700" cy="700" r="70"/></g>`;
const WINDOW = `<rect x="430" y="380" width="160" height="110" stroke="#2f6fe0"/>`;
const BUMPER = `<path d="M400 700 H630" stroke="#3aa64a"/>`;
const BODY = `<path d="M200 700 V520 H830 V700" stroke="#f39a1e"/>`;
const ROOF = `<path d="M330 520 Q512 280 700 520" stroke="#8a35c9"/>`;

async function ink(png: Buffer): Promise<Set<number>> {
  const { data } = await sharp(png).grayscale().raw().toBuffer({ resolveWithObject: true });
  const s = new Set<number>();
  for (let i = 0; i < data.length; i++) if (data[i] < 128) s.add(i);
  return s;
}

test("five colors become five nested stages that only add ink", async () => {
  const { pngs, split } = await buildLayerStages(await colored(WHEELS + WINDOW + BUMPER + BODY + ROOF), 5);
  assert.equal(pngs.length, 5);
  assert.equal(split.found, 5);
  assert.ok(split.colorShare > 0.8, `colorShare ${split.colorShare}`);
  const stages = await Promise.all(pngs.map(ink));
  for (let k = 1; k < 5; k++) {
    for (const i of stages[k - 1]) assert.ok(stages[k].has(i), `stage ${k} ⊆ stage ${k + 1}`);
    assert.ok(stages[k].size > stages[k - 1].size + 200, `stage ${k + 1} adds visible ink`);
  }
  // Stage 1 is only the wheels: nothing in the upper half of the picture yet.
  for (const i of stages[0]) assert.ok(Math.floor(i / split.size) > 560, "stage 1 has only the wheels");
  assert.ok(Math.abs(split.inkShare.reduce((a, b) => a + b, 0) - 1) < 1e-6);
});

test("the last stage contains every line of the picture", async () => {
  const img = await colored(WHEELS + WINDOW + BUMPER + BODY + ROOF);
  const { pngs } = await buildLayerStages(img, 5);
  const last = await ink(pngs[4]);
  const { data } = await sharp(img).resize(1024, 1024).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let total = 0;
  let kept = 0;
  for (let i = 0; i < 1024 * 1024; i++) {
    if (Math.min(data[i * 3], data[i * 3 + 1], data[i * 3 + 2]) > 60) continue; // solid ink only
    total++;
    if (last.has(i)) kept++;
  }
  assert.ok(kept / total > 0.97, `kept ${kept}/${total}`);
});

test("a missing color is filled by halving the biggest layer", async () => {
  // The model never used green: still five visibly different stages.
  const { pngs, split } = await buildLayerStages(await colored(WHEELS + WINDOW + BODY + ROOF), 5);
  assert.equal(split.found, 4);
  assert.equal(pngs.length, 5);
  const stages = await Promise.all(pngs.map(ink));
  for (let k = 1; k < 5; k++) assert.ok(stages[k].size > stages[k - 1].size + 200, `stage ${k + 1} adds ink`);
});

test("black lines join the colored line they touch; detached black goes last", async () => {
  const touching = `<path d="M830 620 H900" stroke="#111"/>`; // touches the orange body
  const detached = `<path d="M100 150 H220" stroke="#111"/>`;
  const split = await splitLayers(await colored(WHEELS + WINDOW + BUMPER + BODY + ROOF + touching + detached), 5);
  const at = (x: number, y: number) => split.masks.findIndex((m) => m[y * split.size + x]);
  assert.equal(at(880, 620), 3, "touching black line is part of the body layer");
  assert.equal(at(160, 150), 4, "detached black line shows in the last stage");
});

test("a picture without the color code is reported as such", async () => {
  const black = (WHEELS + WINDOW + BODY + ROOF).replace(/stroke="#[0-9a-f]{6}"/g, 'stroke="#111"');
  const split = await splitLayers(await colored(black), 5);
  assert.ok(split.colorShare < 0.1);
  assert.ok(split.found <= 1);
});

test("six stages use the sixth color", async () => {
  const extra = `<path d="M150 860 H880" stroke="#19b8b0"/>`;
  const split = await splitLayers(await colored(WHEELS + WINDOW + BUMPER + BODY + ROOF + extra), 6);
  assert.equal(split.found, 6);
});
