/**
 * Generates one word's drawing stages in the background.
 *
 * Default ("layers" pipeline): the LLM plans the parts, ONE image call draws the
 * finished doodle with every part in its own line color, and layer-split.ts cuts
 * it into cumulative stages. All stages are ready together (~10-13 s after the
 * word is known) and nothing is generated while the round runs.
 *
 * Older pipelines stay available: DRAWING_PIPELINE=additive (each part edited
 * onto the previous image, sequential) and DRAWING_PIPELINE=final (finished
 * picture, then erased backwards by the model).
 */
import { mkdir, writeFile } from "node:fs/promises";
import { LADDER_LEVELS, LEVEL_NAMES, type DrawingStage, type DrawingStyle } from "../shared/types";
import * as falApi from "./fal";
import { fetchImage } from "./stroke-guard";
import { buildStages, keptShare } from "./stage-builder";
import { buildLayerStages, type LayerSplit } from "./layer-split";

/** "layers" (default): one color-coded drawing cut into stages. "additive": draw part by part.
 *  "final": finished picture first, then erased by the model. */
const PIPELINE = process.env.DRAWING_PIPELINE ?? "layers";
/** Layers pipeline: if the main model hasn't answered by then, the fast fallback model starts too. */
const LAYER_HEDGE_MS = Number(process.env.LAYER_HEDGE_MS ?? 16000);
/** Layers pipeline: typical time from word to all stages, for the countdown before anything is measured. */
const LAYER_EXPECTED_MS = 13000;
/** "simple" (default): first version's prompts, one call per step, stroke lock only.
 *  "guarded": planned layout, retries, fallback model, optional vision check. */
const MODE = process.env.DRAWING_MODE ?? "simple";
const SAVE_FRAMES = process.env.SAVE_FRAMES !== "0" && !falApi.MOCK_MODE;
/** Rough guess before we've measured anything, ms. */
const DEFAULT_STEP_MS = 15000;

export class DrawingJob {
  stages: DrawingStage[] = [];
  error: string | null = null;
  done = false;
  plan: falApi.DrawingPlan | null = null;
  /** Human-readable generator state for the waiting screen. */
  status = "Kelime planlanıyor…";
  private cancelled = false;
  /** True when all stages arrive together (layers pipeline). */
  private batch = false;
  private listeners = new Set<() => void>();
  private startedAt = Date.now();
  private stepStartedAt = Date.now();
  private stepDurations: number[] = [];

  /** Level name per stage (ladder style only). */
  levels: string[] = [];

  constructor(
    readonly word: string,
    readonly stageCount: number,
    readonly style: DrawingStyle = "doodle",
  ) {
    void this.run();
  }

  get readyCount(): number {
    let n = 0;
    while (n < this.stages.length && this.stages[n].imageUrl) n++;
    return n;
  }

  /** Average step time so far (ms). */
  get avgStepMs(): number {
    const d = this.stepDurations;
    return d.length ? d.reduce((a, b) => a + b, 0) / d.length : DEFAULT_STEP_MS;
  }

  /** Best guess of when stage `index` (0-based) will be ready, epoch ms. */
  estimateReadyAt(index: number): number {
    const ready = this.readyCount;
    if (index < ready) return Date.now();
    // Layers pipeline: every stage arrives in one batch.
    if (this.batch) return Math.max(Date.now() + 500, this.startedAt + LAYER_EXPECTED_MS);
    const inFlight = Math.max(0, this.avgStepMs - (Date.now() - this.stepStartedAt));
    return Date.now() + inFlight + (index - ready) * this.avgStepMs;
  }

  onUpdate(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Stop spending money on this chain (word changed, room closed…). */
  cancel(): void {
    this.cancelled = true;
    this.listeners.clear();
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private log(msg: string): void {
    console.log(`[drawing-job] "${this.word}" ${msg}`);
  }

  /** Timings and attempts for the generation report. */
  timeline: JobTimeline = { word: "", startedAt: 0, steps: [] };

  private async run(): Promise<void> {
    const t0 = Date.now();
    this.timeline = { word: this.word, startedAt: t0, steps: [] };
    const dir = `.logs/frames/${new Date().toISOString().replace(/[:.]/g, "-")}-${this.word.replace(/\s+/g, "-")}`;
    const rel = () => Date.now() - t0;
    try {
      if (this.style === "ladder") return await this.runLadder(t0);
      // 1. Plan: one iconic depiction + parts ordered least → most revealing.
      this.batch = PIPELINE === "layers";
      this.plan =
        PIPELINE === "layers"
          ? await falApi.planLayers(this.word, this.stageCount)
          : MODE === "simple"
            ? await falApi.planSimple(this.word, this.stageCount)
            : await falApi.planDrawing(this.word, this.stageCount);
      if (this.cancelled) return;
      this.timeline.planMs = rel();
      this.log(`plan ${(rel() / 1000).toFixed(1)}s: ${this.plan.depiction} | ${this.plan.parts.join(" → ")}`);
      this.stages = this.plan.parts.map((partLabel, index) => ({ index, partLabel, imageUrl: null }));
      this.status = "Bitmiş çizim hazırlanıyor…";
      this.emit();

      if (falApi.MOCK_MODE) return await this.runMock();
      if (PIPELINE === "layers") return await this.runLayers(t0, dir);
      if (PIPELINE !== "final") return await this.runAdditive(t0, dir);

      // 2. The finished picture, in one call.
      const finalStart = rel();
      const finalUrl = await falApi.drawFinal(this.plan);
      const finalBuf = await fetchImage(finalUrl);
      if (this.cancelled) return;
      this.timeline.final = { startMs: finalStart, endMs: rel(), url: finalUrl };
      this.log(`final ${((rel() - finalStart) / 1000).toFixed(1)}s`);
      this.status = "Adımlara bölünüyor…";
      this.emit();

      // 3. Every earlier step in parallel: erase the parts that come later.
      const parts = this.plan.parts;
      const n = parts.length;
      const erased = await Promise.all(
        Array.from({ length: n - 1 }, async (_, k) => {
          const start = rel();
          const remove = parts.slice(k + 1);
          const keep = parts.slice(0, k + 1);
          const attempts: { url: string; kept: number; ms: number }[] = [];
          let buf: Buffer | null = null;
          for (const strict of [false, true]) {
            if (this.cancelled) return null;
            const s0 = rel();
            try {
              const url = await falApi.eraseParts(finalUrl, remove, keep, strict);
              const b = await fetchImage(url);
              const kept = await keptShare(finalBuf, b);
              attempts.push({ url, kept, ms: rel() - s0 });
              // Must remove something and keep something; otherwise try once more.
              if (kept > 0.02 && kept < 0.97) {
                buf = b;
                break;
              }
              buf ??= kept > 0.02 ? b : null;
            } catch (err) {
              console.warn(`[drawing-job] "${this.word}" erase ${k + 1} failed:`, (err as Error).message);
            }
          }
          this.timeline.steps[k] = { index: k, part: parts[k], startMs: start, endMs: rel(), attempts };
          return buf;
        }),
      );
      if (this.cancelled) return;

      // 4. Nested stages from the finished picture's own pixels, uploaded in parallel.
      const buildStart = rel();
      const { pngs, stats } = await buildStages(finalBuf, erased);
      const urls = await Promise.all(pngs.map((png, k) => (k === n - 1 ? Promise.resolve(finalUrl) : falApi.storePng(png))));
      if (this.cancelled) return;
      this.timeline.steps[n - 1] = { index: n - 1, part: parts[n - 1], startMs: finalStart, endMs: this.timeline.final.endMs, attempts: [] };
      this.timeline.buildMs = rel() - buildStart;
      urls.forEach((url, k) => {
        this.stages[k].imageUrl = url;
        this.timeline.steps[k].url = url;
        this.timeline.steps[k].inkShare = stats[k].inkShare;
      });
      this.timeline.readyMs = rel();
      this.status = "Hazır";
      this.stepDurations = [rel()]; // whole batch arrives together
      this.log(`all ${n} stages ready in ${(rel() / 1000).toFixed(1)}s (ink: ${stats.map((x) => Math.round(x.inkShare * 100) + "%").join(" ")})`);
      if (SAVE_FRAMES) {
        await mkdir(dir, { recursive: true });
        await Promise.all([
          writeFile(`${dir}/plan.json`, JSON.stringify(this.plan, null, 2)),
          writeFile(`${dir}/timeline.json`, JSON.stringify(this.timeline, null, 2)),
          ...pngs.map((png, k) => writeFile(`${dir}/step-${k + 1}.png`, png)),
        ]).catch(() => {});
      }
      jobTimelines.push(this.timeline);
      if (jobTimelines.length > 50) jobTimelines.shift();
      this.emit();
    } catch (err) {
      this.error = (err as Error).message;
      console.error(`[drawing-job] "${this.word}":`, err);
    } finally {
      this.done = true;
      this.emit();
    }
  }

  /**
   * Layers pipeline: one color-coded drawing of the finished doodle, cut into
   * cumulative stages by color. If the main model is late or fails, the fast
   * fallback model is started too and the first usable picture wins.
   */
  private async runLayers(t0: number, dir: string): Promise<void> {
    const rel = () => Date.now() - t0;
    const plan = this.plan!;
    const n = this.stages.length;
    this.status = "Çiziliyor…";
    this.emit();
    const drawStart = rel();

    type Drawn = { which: "primary" | "fallback"; url: string; buf: Buffer; pngs: Buffer[]; split: LayerSplit; ms: number };
    const weak: Drawn[] = [];
    const attempt = async (which: "primary" | "fallback"): Promise<Drawn> => {
      const s0 = rel();
      const url = await falApi.drawColorCoded(plan, which);
      const buf = await fetchImage(url);
      const { pngs, split } = await buildLayerStages(buf, n);
      const drawn: Drawn = { which, url, buf, pngs, split, ms: rel() - s0 };
      this.log(
        `${which} ${(drawn.ms / 1000).toFixed(1)}s: ${split.found}/${n} layers, colored ${Math.round(split.colorShare * 100)}%, ink ${split.inkShare.map((x) => Math.round(x * 100) + "%").join(" ")}`,
      );
      // The model must have followed the color code: most ink colored, at most one layer missing.
      if (split.colorShare < 0.5 || split.found < n - 1) {
        weak.push(drawn);
        throw new Error(`${which}: color code not followed`);
      }
      return drawn;
    };

    const primary = attempt("primary");
    primary.catch(() => {}); // handled below
    let hedge: ReturnType<typeof setTimeout> | undefined;
    const early = await Promise.race([
      primary.then((d) => d, (err: Error) => err),
      new Promise<"late">((res) => (hedge = setTimeout(res, LAYER_HEDGE_MS, "late"))),
    ]);
    clearTimeout(hedge);
    if (this.cancelled) return;
    let drawn: Drawn | null = null;
    if (early !== "late" && !(early instanceof Error)) drawn = early;
    else {
      this.log(early === "late" ? `main model late (> ${LAYER_HEDGE_MS / 1000}s), starting the fallback too` : `main model failed (${early.message}), using the fallback`);
      drawn = await Promise.any([primary, attempt("fallback")]).catch(() => null);
      // Nobody followed the color code well: use the best weak picture, its missing layers were filled by halving.
      drawn ??= weak.sort((a, b) => b.split.found - a.split.found)[0] ?? null;
    }
    if (this.cancelled) return;
    if (!drawn) throw new Error("Çizim üretilemedi");

    this.timeline.final = { startMs: drawStart, endMs: rel(), url: drawn.url };
    this.status = "Adımlara ayrılıyor…";
    const buildStart = rel();
    const urls = await Promise.all(drawn.pngs.map((png) => falApi.storePng(png)));
    if (this.cancelled) return;
    this.timeline.buildMs = rel() - buildStart;
    let ink = 0;
    urls.forEach((url, k) => {
      ink += drawn.split.inkShare[k];
      this.stages[k].imageUrl = url;
      this.timeline.steps[k] = { index: k, part: plan.parts[k], startMs: drawStart, endMs: rel(), attempts: [{ url: drawn.url, kept: 1, ms: drawn.ms }], url, inkShare: ink };
    });
    this.timeline.readyMs = rel();
    this.stepDurations = [rel()]; // whole batch arrives together
    this.status = "Hazır";
    this.log(`all ${n} stages ready in ${(rel() / 1000).toFixed(1)}s (${drawn.which} model, draw ${(drawn.ms / 1000).toFixed(1)}s, upload ${(this.timeline.buildMs / 1000).toFixed(1)}s)`);
    if (SAVE_FRAMES) {
      await mkdir(dir, { recursive: true });
      await Promise.all([
        writeFile(`${dir}/plan.json`, JSON.stringify(plan, null, 2)),
        writeFile(`${dir}/timeline.json`, JSON.stringify({ plan, timeline: this.timeline, model: drawn.which }, null, 2)),
        writeFile(`${dir}/color.png`, drawn.buf),
        ...drawn.pngs.map((png, k) => writeFile(`${dir}/step-${k + 1}.png`, png)),
      ]).catch(() => {});
    }
    jobTimelines.push(this.timeline);
    if (jobTimelines.length > 50) jobTimelines.shift();
  }

  /**
   * Additive pipeline: stage 1 on a blank canvas, then every next part is drawn
   * onto the previous stage (stroke-guarded). Stages become available one by one,
   * ~10 s apart, and the round engine starts once the rest will arrive in time.
   */
  private async runAdditive(t0: number, dir: string): Promise<void> {
    const rel = () => Date.now() - t0;
    const plan = this.plan!;
    const n = this.stages.length;
    this.status = "Çiziliyor…";
    this.emit();
    let prevUrl: string | null = null;
    let prevBuf: Buffer | undefined;
    let carried: string | null = null;
    for (const stage of this.stages) {
      if (this.cancelled) return;
      const start = rel();
      this.stepStartedAt = Date.now();
      let attempts: { url: string; kept: number; ms: number }[] = [];
      if (!prevUrl) {
        stage.imageUrl = MODE === "simple" ? await falApi.drawFirstStageSimple(stage.partLabel) : await falApi.drawFirstStage(stage.partLabel, plan);
        prevBuf = await fetchImage(stage.imageUrl);
        attempts = [{ url: stage.imageUrl, kept: 1, ms: rel() - start }];
      } else {
        const part: string = carried ? `${carried}; and ${stage.partLabel}` : stage.partLabel;
        const res: falApi.AddPartResult =
          MODE === "simple"
            ? await falApi.addPartSimple(prevUrl, part, stage.index + 1, prevBuf)
            : await falApi.addPart(prevUrl, part, stage.index + 1, { plan, total: n, prevBuffer: prevBuf });
        stage.imageUrl = res.url;
        prevBuf = res.buffer;
        carried = res.skipped && stage.index < n - 1 ? part : null;
        attempts = res.attempts.map((a) => ({ url: "", kept: a.report.preserved, ms: 0 }));
        if (res.skipped) this.log(`step ${stage.index + 1} kept previous frame, carrying the part forward`);
      }
      if (this.cancelled) return;
      const ms = rel() - start;
      this.stepDurations.push(ms);
      this.timeline.steps[stage.index] = { index: stage.index, part: stage.partLabel, startMs: start, endMs: rel(), attempts, url: stage.imageUrl ?? undefined };
      this.log(`step ${stage.index + 1}/${n} ${(ms / 1000).toFixed(1)}s (${attempts.length} attempt${attempts.length > 1 ? "s" : ""}): ${stage.partLabel}`);
      if (SAVE_FRAMES && prevBuf) {
        await mkdir(dir, { recursive: true }).catch(() => {});
        await writeFile(`${dir}/step-${stage.index + 1}.png`, prevBuf).catch(() => {});
      }
      prevUrl = stage.imageUrl;
      this.status = `Çiziliyor… ${stage.index + 1}/${n}`;
      this.emit();
    }
    this.timeline.readyMs = rel();
    this.status = "Hazır";
    this.log(`all ${n} stages in ${(rel() / 1000).toFixed(1)}s`);
    if (SAVE_FRAMES) await writeFile(`${dir}/timeline.json`, JSON.stringify({ plan, timeline: this.timeline }, null, 2)).catch(() => {});
    jobTimelines.push(this.timeline);
    if (jobTimelines.length > 50) jobTimelines.shift();
  }

  /** Detail ladder (match mode): line → shading → setting → color → pointer, each on the previous image. */
  private async runLadder(t0: number): Promise<void> {
    const rel = () => Date.now() - t0;
    const lv = LADDER_LEVELS[Math.min(5, Math.max(1, this.stageCount))];
    this.levels = lv.map((i) => LEVEL_NAMES[i]);
    const plan = await falApi.planLadder(this.word);
    if (this.cancelled) return;
    this.timeline.planMs = rel();
    const labels = falApi.ladderPartLabels(plan);
    this.log(`ladder plan ${(rel() / 1000).toFixed(1)}s: ${labels.join(" → ")}`);
    this.stages = lv.map((level, index) => ({ index, partLabel: labels[level], imageUrl: null }));
    this.status = "Çiziliyor…";
    this.emit();
    let prev: string | null = null;
    for (const [index, level] of lv.entries()) {
      if (this.cancelled) return;
      const start = rel();
      this.stepStartedAt = Date.now();
      const url = await falApi.ladderStep(prev, level, plan);
      if (this.cancelled) return;
      this.stages[index].imageUrl = url;
      prev = url;
      const ms = rel() - start;
      this.stepDurations.push(ms);
      this.timeline.steps[index] = { index, part: labels[level], startMs: start, endMs: rel(), attempts: [], url };
      this.log(`ladder ${LEVEL_NAMES[level]} ${(ms / 1000).toFixed(1)}s`);
      this.status = `Çiziliyor… ${index + 1}/${lv.length}`;
      this.emit();
    }
    this.timeline.readyMs = rel();
    this.status = "Hazır";
    jobTimelines.push(this.timeline);
  }

  private async runMock(): Promise<void> {
    for (const stage of this.stages) {
      if (this.cancelled) return;
      stage.imageUrl = await falApi.drawFirstStage(stage.partLabel); // mock image + MOCK_STEP_MS delay
      stage.imageUrl = stage.imageUrl.replace("MOCK step 1", `MOCK step ${stage.index + 1}`);
    }
    this.timeline.readyMs = Date.now() - this.timeline.startedAt;
    this.emit();
  }
}

export interface JobTimeline {
  word: string;
  startedAt: number;
  planMs?: number;
  final?: { startMs: number; endMs: number; url: string };
  steps: { index: number; part: string; startMs: number; endMs: number; attempts: { url: string; kept: number; ms: number }[]; url?: string; inkShare?: number }[];
  buildMs?: number;
  readyMs?: number;
}

/** Recent job timelines (for the generation report). */
export const jobTimelines: JobTimeline[] = [];
