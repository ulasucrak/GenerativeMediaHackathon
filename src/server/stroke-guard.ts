/**
 * Stroke guard: makes sure a new drawing stage never changes what was already drawn.
 *
 * 1. check  – compare the model's new frame with the previous frame. Every dark
 *             (ink) pixel of the previous frame must still be dark in the new one,
 *             within a small tolerance for anti-aliasing / 1–2px jitter.
 * 2. compose – darken-blend the previous frame over the new one. Old strokes are
 *             then guaranteed to be present pixel for pixel; the model can only add.
 *
 * The caller retries (or switches model) when the check fails, so we don't end up
 * with ghost duplicates of moved strokes, and always ships the composed image.
 */
import sharp from "sharp";

/** Analysis resolution. Small enough to be fast, big enough for 1–2px strokes. */
export const ANALYSIS_SIZE = 512;
/** Grayscale value below which a pixel counts as ink. */
export const INK_THRESHOLD = 140;
/** How far (px at ANALYSIS_SIZE) an old stroke may "move" and still count as kept. */
export const TOLERANCE_PX = 3;
/** Share of old ink that must survive for the new frame to be accepted. */
export const MIN_PRESERVED = 0.9;
/** New ink (share of image area) needed to count as "something was added". Small parts (two dots for eyes) are ~0.03%. */
export const MIN_ADDED = 0.0002;

export interface GuardReport {
  preserved: number; // 0..1 share of previous ink still present in the new frame
  added: number; // 0..1 share of the image area that is new ink
  ok: boolean;
}

export interface Mask {
  width: number;
  height: number;
  ink: Uint8Array; // 1 = ink
}

/** Load any image as an ink mask at ANALYSIS_SIZE × ANALYSIS_SIZE (letterboxed onto white). */
export async function inkMask(img: Buffer, size = ANALYSIS_SIZE): Promise<Mask> {
  const { data } = await sharp(img)
    .flatten({ background: "#ffffff" })
    // Positive-only kernel: lanczos ringing could make ink next to new ink look lighter.
    .resize(size, size, { fit: "contain", background: "#ffffff", kernel: "linear" })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ink = new Uint8Array(size * size);
  for (let i = 0; i < ink.length; i++) ink[i] = data[i] < INK_THRESHOLD ? 1 : 0;
  return { width: size, height: size, ink };
}

/** Square dilation of a mask by r pixels (separable, O(n·r)). */
export function dilate(m: Mask, r: number): Mask {
  const { width: w, height: h } = m;
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let dx = -r; dx <= r && !v; dx++) {
        const xx = x + dx;
        if (xx >= 0 && xx < w && m.ink[y * w + xx]) v = 1;
      }
      tmp[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let dy = -r; dy <= r && !v; dy++) {
        const yy = y + dy;
        if (yy >= 0 && yy < h && tmp[yy * w + x]) v = 1;
      }
      out[y * w + x] = v;
    }
  }
  return { width: w, height: h, ink: out };
}

/** Pure comparison of two masks of the same size. */
export function compareMasks(prev: Mask, next: Mask, tolerance = TOLERANCE_PX): GuardReport {
  const nextNear = dilate(next, tolerance);
  const prevNear = dilate(prev, tolerance);
  let prevInk = 0;
  let kept = 0;
  let added = 0;
  for (let i = 0; i < prev.ink.length; i++) {
    if (prev.ink[i]) {
      prevInk++;
      if (nextNear.ink[i]) kept++;
    }
    if (next.ink[i] && !prevNear.ink[i]) added++;
  }
  const preserved = prevInk === 0 ? 1 : kept / prevInk;
  const addedShare = added / prev.ink.length;
  return { preserved, added: addedShare, ok: preserved >= MIN_PRESERVED && addedShare >= MIN_ADDED };
}

export async function checkFrame(prev: Buffer, next: Buffer): Promise<GuardReport> {
  const [a, b] = await Promise.all([inkMask(prev), inkMask(next)]);
  return compareMasks(a, b);
}

/**
 * Darken-blend `prev` over `next` at prev's resolution: result = min(prev, next)
 * per channel. Every old ink pixel is kept exactly; white areas take the new frame.
 */
export async function composeKeepingStrokes(prev: Buffer, next: Buffer): Promise<Buffer> {
  const top = await sharp(prev).flatten({ background: "#ffffff" }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels } = top.info;
  const base = await sharp(next)
    .flatten({ background: "#ffffff" })
    .resize(w, h, { fit: "contain", background: "#ffffff" })
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer();
  // Exact per-channel minimum (darken) in sRGB byte space: old ink can only get darker, never lighter.
  const out = Buffer.allocUnsafe(top.data.length);
  for (let i = 0; i < out.length; i++) out[i] = Math.min(top.data[i], base[i]);
  return sharp(out, { raw: { width: w, height: h, channels } }).png().toBuffer();
}

export async function fetchImage(url: string): Promise<Buffer> {
  if (url.startsWith("data:")) {
    const comma = url.indexOf(",");
    const meta = url.slice(5, comma);
    const body = url.slice(comma + 1);
    return meta.endsWith(";base64") ? Buffer.from(body, "base64") : Buffer.from(decodeURIComponent(body));
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch ${url}: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}
