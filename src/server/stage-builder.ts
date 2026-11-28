/**
 * Stage builder for the "final first" pipeline.
 *
 * 1. The image model draws the FINISHED picture once.
 * 2. For every earlier step k, the model erases the parts that come after k
 *    (all these calls run in parallel, each starting from the finished picture).
 * 3. Here we turn those erase results into stages that can only ever be made of
 *    the finished picture's own pixels:
 *      keep_k  = ink(erase_k) dilated by a few px   (where the model kept lines)
 *      keep_k &= keep_{k+1}                          (each step ⊆ the next one)
 *      stage_k = final where keep_k, else white
 *    So lines never move or change between steps, and anything the model invented
 *    while erasing is dropped.
 */
import sharp from "sharp";

export const KEEP_INK_THRESHOLD = 170;
export const KEEP_DILATE_PX = 4;

export interface StageStats {
  /** Share of the finished picture's ink present in this stage (0..1). */
  inkShare: number;
}

interface Gray {
  w: number;
  h: number;
  px: Uint8Array;
}

async function gray(img: Buffer, w?: number, h?: number): Promise<Gray> {
  let p = sharp(img).flatten({ background: "#ffffff" });
  if (w && h) p = p.resize(w, h, { fit: "contain", background: "#ffffff", kernel: "linear" });
  const { data, info } = await p.grayscale().raw().toBuffer({ resolveWithObject: true });
  return { w: info.width, h: info.height, px: new Uint8Array(data.buffer, data.byteOffset, data.length) };
}

function dilateMask(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let run = -1; // last ink x seen
    const row = y * w;
    // forward/backward sweep gives "distance to nearest ink in row <= r"
    const near = new Int32Array(w).fill(1 << 30);
    for (let x = 0; x < w; x++) {
      if (m[row + x]) run = x;
      if (run >= 0) near[x] = x - run;
    }
    run = -1;
    for (let x = w - 1; x >= 0; x--) {
      if (m[row + x]) run = x;
      if (run >= 0) near[x] = Math.min(near[x], run - x);
      tmp[row + x] = near[x] <= r ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let run = -1;
    const near = new Int32Array(h).fill(1 << 30);
    for (let y = 0; y < h; y++) {
      if (tmp[y * w + x]) run = y;
      if (run >= 0) near[y] = y - run;
    }
    run = -1;
    for (let y = h - 1; y >= 0; y--) {
      if (tmp[y * w + x]) run = y;
      if (run >= 0) near[y] = Math.min(near[y], run - y);
      out[y * w + x] = near[y] <= r ? 1 : 0;
    }
  }
  return out;
}

/** How much of the finished picture's ink an erase result kept (quick validity check). */
export async function keptShare(final: Buffer, erased: Buffer): Promise<number> {
  const f = await gray(final);
  const e = await gray(erased, f.w, f.h);
  const keep = dilateMask(ink(e), f.w, f.h, KEEP_DILATE_PX);
  let total = 0;
  let kept = 0;
  for (let i = 0; i < f.px.length; i++) {
    if (f.px[i] < KEEP_INK_THRESHOLD) {
      total++;
      if (keep[i]) kept++;
    }
  }
  return total ? kept / total : 0;
}

function ink(g: Gray): Uint8Array {
  const m = new Uint8Array(g.w * g.h);
  for (let i = 0; i < m.length; i++) m[i] = g.px[i] < KEEP_INK_THRESHOLD ? 1 : 0;
  return m;
}

/**
 * Build nested stages from the finished picture and the erase results.
 * `erased[k]` is the picture with only parts 0..k left (k = 0..n-2); the last stage
 * is the finished picture itself. Returns n PNG buffers (stage 1..n).
 */
export async function buildStages(final: Buffer, erased: (Buffer | null)[]): Promise<{ pngs: Buffer[]; stats: StageStats[] }> {
  const f = await gray(final);
  const n = erased.length + 1;
  const keeps: Uint8Array[] = new Array(n);
  keeps[n - 1] = new Uint8Array(f.w * f.h).fill(1);
  for (let k = n - 2; k >= 0; k--) {
    const src = erased[k];
    let keep: Uint8Array;
    if (src) {
      const e = await gray(src, f.w, f.h);
      keep = dilateMask(ink(e), f.w, f.h, KEEP_DILATE_PX);
    } else {
      keep = keeps[k + 1].slice(); // missing erase result: repeat the next stage
    }
    const next = keeps[k + 1];
    for (let i = 0; i < keep.length; i++) keep[i] &= next[i];
    keeps[k] = keep;
  }

  let finalInk = 0;
  for (let i = 0; i < f.px.length; i++) if (f.px[i] < KEEP_INK_THRESHOLD) finalInk++;

  const pngs: Buffer[] = [];
  const stats: StageStats[] = [];
  for (let k = 0; k < n; k++) {
    const out = Buffer.alloc(f.w * f.h, 255);
    let inkCount = 0;
    for (let i = 0; i < out.length; i++) {
      if (keeps[k][i]) {
        out[i] = f.px[i];
        if (f.px[i] < KEEP_INK_THRESHOLD) inkCount++;
      }
    }
    stats.push({ inkShare: finalInk ? inkCount / finalInk : 0 });
    pngs.push(await sharp(out, { raw: { width: f.w, height: f.h, channels: 1 } }).png().toBuffer());
  }
  return { pngs, stats };
}
