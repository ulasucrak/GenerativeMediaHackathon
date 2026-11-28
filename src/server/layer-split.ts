/**
 * Layer splitter for the "layers" pipeline.
 *
 * The image model draws the FINISHED doodle once, with every planned part in its
 * own line color. Here we cut that picture into one layer per color and build the
 * stages as cumulative layers, rendered in black:
 *
 *   stage_k = layer_1 ∪ … ∪ layer_k
 *
 * So every stage is made only of the finished picture's own pixels: lines can't
 * move or change between steps, parts sit where they belong (the picture was drawn
 * as a whole) and no model call is needed while the round is running.
 */
import sharp from "sharp";

/** Colors the image model is asked to use, in reveal order (step 1 = first color). */
export const LAYER_COLORS = [
  { name: "red", hue: 0 },
  { name: "blue", hue: 222 },
  { name: "green", hue: 137 },
  { name: "orange", hue: 32 },
  { name: "purple", hue: 281 },
  { name: "turquoise", hue: 180 },
] as const;

export const MAX_LAYERS = LAYER_COLORS.length;
/** Working resolution (square). */
export const LAYER_SIZE = 1024;
/** A pixel is ink when its darkest channel is this far below white. */
const INK_MIN_DARKNESS = 90;
/** Pixels this saturated and this close to a cluster hue seed that cluster. */
const SEED_MIN_SATURATION = 0.5;
const SEED_MAX_HUE_DISTANCE = 16;
/** Same-color specks smaller than this that touch another color are junction fringes. */
const SPECK_MAX_PX = 160;
/** A layer with fewer ink pixels than this counts as missing. */
const MIN_LAYER_PX = 120;

export interface LayerSplit {
  size: number;
  /** One mask per stage, in reveal order (1 = ink of that layer). Always `count` masks. */
  masks: Uint8Array[];
  /** Share of all ink in each layer (0..1). */
  inkShare: number[];
  /** Share of ink pixels that had a clear color of their own (low = the model ignored the color code). */
  colorShare: number;
  /** How many layers the model's colors really produced (before filling missing ones). */
  found: number;
}

const hueOf = (r: number, g: number, b: number): number => {
  const mx = Math.max(r, g, b);
  const d = mx - Math.min(r, g, b);
  if (!d) return 0;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};
const hueDist = (a: number, b: number): number => {
  const d = Math.abs(a - b);
  return Math.min(d, 360 - d);
};
const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/** Cut a color-coded line drawing into `count` layers (reveal order = LAYER_COLORS order). */
export async function splitLayers(img: Buffer, count: number, size = LAYER_SIZE): Promise<LayerSplit> {
  const K = Math.min(Math.max(count, 1), MAX_LAYERS);
  const { data } = await sharp(img)
    .flatten({ background: "#ffffff" })
    .resize(size, size, { fit: "contain", background: "#ffffff" })
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const n = size * size;
  const inkIdx: number[] = [];
  const hue = new Float32Array(n);
  const sat = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 3], g = data[i * 3 + 1], b = data[i * 3 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (255 - mn < INK_MIN_DARKNESS) continue;
    inkIdx.push(i);
    hue[i] = hueOf(r, g, b);
    sat[i] = mx ? (mx - mn) / mx : 0;
  }

  // Fit the hue clusters to this image (k-means on the hue circle, seeded with the
  // asked colors): models never hit the exact hues, a fixed palette loses layers.
  let centers: number[] = LAYER_COLORS.slice(0, K).map((c) => c.hue);
  const nearest = (h: number): [number, number] => {
    let best = 0, bd = Infinity;
    for (let k = 0; k < K; k++) {
      const d = hueDist(h, centers[k]);
      if (d < bd) { bd = d; best = k; }
    }
    return [best, bd];
  };
  for (let it = 0; it < 6; it++) {
    const sx = new Float64Array(K), sy = new Float64Array(K), c = new Int32Array(K);
    for (const i of inkIdx) {
      if (sat[i] < SEED_MIN_SATURATION) continue;
      const [k] = nearest(hue[i]);
      const a = (hue[i] * Math.PI) / 180;
      sx[k] += Math.cos(a); sy[k] += Math.sin(a); c[k]++;
    }
    centers = centers.map((old, k) => (c[k] > 50 ? ((Math.atan2(sy[k], sx[k]) * 180) / Math.PI + 360) % 360 : old));
  }

  // Clearly colored pixels seed their layer; anti-aliased fringes and any black ink
  // take the label of the nearest seeded pixel.
  let label = new Int8Array(n).fill(-1);
  let frontier: number[] = [];
  let seeded = 0;
  for (const i of inkIdx) {
    const [k, d] = nearest(hue[i]);
    if (sat[i] >= SEED_MIN_SATURATION && d <= SEED_MAX_HUE_DISTANCE) { label[i] = k; seeded++; }
    else frontier.push(i);
  }
  for (let pass = 0; pass < 120 && frontier.length; pass++) {
    const next: number[] = [];
    const upd: [number, number][] = [];
    for (const i of frontier) {
      const x = i % size, y = (i / size) | 0;
      const votes = new Int16Array(K);
      let any = false;
      for (const [dx, dy] of N8) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
        const l = label[yy * size + xx];
        if (l >= 0) { votes[l]++; any = true; }
      }
      if (any) upd.push([i, votes.indexOf(Math.max(...votes))]);
      else next.push(i);
    }
    if (!upd.length) break;
    for (const [i, l] of upd) label[i] = l;
    frontier = next;
  }
  // Ink that touches no colored line at all (the model used black for a detached
  // part): keep it, in the last and most revealing layer.
  for (const i of frontier) label[i] = K - 1;

  // Majority filter: thin mislabelled fringes where two colors touch.
  for (let pass = 0; pass < 2; pass++) {
    const out = new Int8Array(label);
    for (const i of inkIdx) {
      const x = i % size, y = (i / size) | 0;
      const votes = new Int16Array(K);
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
          const l = label[yy * size + xx];
          if (l >= 0) votes[l]++;
        }
      }
      out[i] = votes.indexOf(Math.max(...votes));
    }
    label = out;
  }
  // Tiny same-color specks that touch another color are junction artefacts: give
  // them to that neighbour, so no stray dots show up in early stages.
  const seen = new Uint8Array(n);
  for (const s of inkIdx) {
    if (seen[s]) continue;
    const L = label[s];
    const comp = [s];
    const votes = new Int32Array(K);
    seen[s] = 1;
    for (let q = 0; q < comp.length; q++) {
      const i = comp[q], x = i % size, y = (i / size) | 0;
      for (const [dx, dy] of N8) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
        const j = yy * size + xx, l = label[j];
        if (l < 0) continue;
        if (l === L) { if (!seen[j]) { seen[j] = 1; comp.push(j); } }
        else votes[l]++;
      }
    }
    const mx = Math.max(...votes);
    if (comp.length < SPECK_MAX_PX && mx > 0) {
      const to = votes.indexOf(mx);
      for (const i of comp) label[i] = to;
    }
  }

  // Layers in reveal order; missing ones are filled by halving the biggest layer,
  // so the game always gets `count` visibly different stages.
  let layers: number[][] = Array.from({ length: K }, () => []);
  for (const i of inkIdx) layers[label[i]].push(i);
  layers = layers.filter((l) => l.length >= MIN_LAYER_PX);
  const found = layers.length;
  while (layers.length > 0 && layers.length < count) {
    let p = 0;
    for (let k = 1; k < layers.length; k++) if (layers[k].length > layers[p].length) p = k;
    if (layers[p].length < MIN_LAYER_PX * 2) break;
    layers.splice(p, 1, ...halve(layers[p], size));
  }
  while (layers.length < count) layers.push([]); // nothing left to split (blank picture)

  const total = Math.max(1, inkIdx.length);
  const masks = layers.map((l) => {
    const m = new Uint8Array(n);
    for (const i of l) m[i] = 1;
    return m;
  });
  return { size, masks, inkShare: layers.map((l) => l.length / total), colorShare: seeded / total, found };
}

/** Split a layer in two along the longer side of its bounding box (at the median pixel). */
function halve(pixels: number[], size: number): [number[], number[]] {
  let x0 = size, x1 = 0, y0 = size, y1 = 0;
  for (const i of pixels) {
    const x = i % size, y = (i / size) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const byX = x1 - x0 >= y1 - y0;
  const key = (i: number) => (byX ? i % size : (i / size) | 0);
  const sorted = [...pixels].sort((a, b) => key(a) - key(b));
  const cut = key(sorted[sorted.length >> 1]);
  const a: number[] = [], b: number[] = [];
  for (const i of pixels) (key(i) < cut ? a : b).push(i);
  return a.length ? [a, b] : [sorted.slice(0, sorted.length >> 1), sorted.slice(sorted.length >> 1)];
}

/** Black-on-white PNG per stage: stage k shows layers 1..k. */
export async function renderStages(split: LayerSplit): Promise<Buffer[]> {
  const { size, masks } = split;
  const acc = Buffer.alloc(size * size, 255);
  const out: Buffer[] = [];
  for (const m of masks) {
    for (let i = 0; i < m.length; i++) if (m[i]) acc[i] = 0;
    // A light blur re-creates the anti-aliased edge the hard mask lost.
    out.push(await sharp(Buffer.from(acc), { raw: { width: size, height: size, channels: 1 } }).blur(0.6).png({ compressionLevel: 6 }).toBuffer());
  }
  return out;
}

/** Color-coded picture → `count` cumulative stage PNGs. */
export async function buildLayerStages(img: Buffer, count: number): Promise<{ pngs: Buffer[]; split: LayerSplit }> {
  const split = await splitLayers(img, count);
  return { pngs: await renderStages(split), split };
}
