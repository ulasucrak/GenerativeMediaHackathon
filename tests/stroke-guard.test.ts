/**
 * Stroke guard tests (offline, no fal calls).
 *   npm test
 */
process.env.FAL_MOCK = "1";
process.env.STROKE_GUARD_TEST = "1";

import { test } from "node:test";
import assert from "node:assert/strict";
import { checkFrame, composeKeepingStrokes, inkMask, compareMasks } from "../src/server/stroke-guard";
import { CIRCLE, EARS, dataUrl, drawing } from "./helpers";

const fal = await import("../src/server/fal");

test("accepts a frame that keeps old strokes and adds new ones", async () => {
  const prev = await drawing(CIRCLE);
  const next = await drawing(CIRCLE + EARS);
  const r = await checkFrame(prev, next);
  assert.ok(r.preserved > 0.99, `preserved ${r.preserved}`);
  assert.ok(r.added > 0.002, `added ${r.added}`);
  assert.equal(r.ok, true);
});

test("tolerates 1-2px jitter / re-rendering of old strokes", async () => {
  const prev = await drawing(CIRCLE);
  const next = await drawing(`<circle cx="514" cy="421" r="201"/>` + EARS);
  const r = await checkFrame(prev, next);
  assert.equal(r.ok, true, JSON.stringify(r));
});

test("rejects a frame where the model moved the old drawing", async () => {
  const prev = await drawing(CIRCLE);
  const next = await drawing(`<circle cx="600" cy="480" r="200"/>` + EARS);
  const r = await checkFrame(prev, next);
  assert.equal(r.ok, false, JSON.stringify(r));
  assert.ok(r.preserved < 0.5);
});

test("rejects a frame where the model erased part of the old drawing", async () => {
  const prev = await drawing(CIRCLE + `<path d="M300 800 H724"/>`);
  const next = await drawing(`<path d="M300 800 H724"/>` + EARS); // circle gone
  const r = await checkFrame(prev, next);
  assert.equal(r.ok, false, JSON.stringify(r));
});

test("rejects a frame that added nothing", async () => {
  const prev = await drawing(CIRCLE);
  const r = await checkFrame(prev, await drawing(CIRCLE));
  assert.equal(r.ok, false);
  assert.ok(r.preserved > 0.99);
});

test("rejects a frame where the model redrew everything differently", async () => {
  const prev = await drawing(CIRCLE + EARS);
  const next = await drawing(`<rect x="200" y="200" width="600" height="500"/>`);
  assert.equal((await checkFrame(prev, next)).ok, false);
});

test("composite keeps every old ink pixel exactly, even if the model erased it", async () => {
  const prev = await drawing(CIRCLE);
  const next = await drawing(EARS); // model dropped the circle
  const out = await composeKeepingStrokes(prev, next);
  const r = compareMasks(await inkMask(prev), await inkMask(out), 0); // zero tolerance
  assert.equal(r.preserved, 1);
  // and the new strokes are there too
  const r2 = compareMasks(await inkMask(next), await inkMask(out), 0);
  assert.equal(r2.preserved, 1);
});

test("composite handles a different output size from the model", async () => {
  const prev = await drawing(CIRCLE, 1024);
  const next = await drawing(CIRCLE + EARS, 768);
  const out = await composeKeepingStrokes(prev, next);
  const r = compareMasks(await inkMask(prev), await inkMask(out), 0);
  assert.equal(r.preserved, 1);
});

test("addPart retries when the model changes old strokes, then ships a guarded frame", async () => {
  const prev = await drawing(CIRCLE);
  const bad = dataUrl(await drawing(`<circle cx="650" cy="520" r="200"/>` + EARS));
  const good = dataUrl(await drawing(CIRCLE + EARS));
  const calls: string[] = [];
  const res = await fal.addPartGuarded(dataUrl(prev), "kulaklar", 2, async (_url, model) => {
    calls.push(model);
    return calls.length === 1 ? bad : good;
  });
  assert.equal(calls.length, 2, "one retry");
  assert.equal(res.attempts[0].report.ok, false);
  assert.equal(res.attempts[1].report.ok, true);
  const shipped = Buffer.from(res.url.split(",")[1], "base64");
  assert.equal(compareMasks(await inkMask(prev), await inkMask(shipped), 0).preserved, 1);
});

test("addPart falls back to the second model and still never loses old strokes", async () => {
  const prev = await drawing(CIRCLE);
  const bad = dataUrl(await drawing(`<circle cx="650" cy="520" r="200"/>`));
  const models: string[] = [];
  const res = await fal.addPartGuarded(dataUrl(prev), "kulaklar", 2, async (_url, model) => {
    models.push(model);
    return bad;
  });
  assert.equal(models.length, 3);
  assert.notEqual(models[2], models[0], "third attempt uses the fallback model");
  const shipped = Buffer.from(res.url.split(",")[1], "base64");
  assert.equal(compareMasks(await inkMask(prev), await inkMask(shipped), 0).preserved, 1);
});
