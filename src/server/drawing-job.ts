/**
 * Generates one word's drawing chain in the background:
 * LLM plans an iconic depiction and splits it into parts → stage 1 on a blank
 * canvas → each next part added onto the previous image (stroke-guarded).
 *
 * Steps are inherently sequential (each edits the previous image), so the job
 * starts as early as possible (when a player locks in a word) and keeps running
 * ahead of the reveal. It also measures step times so the round engine can show
 * an honest countdown instead of freezing.
 */
import { mkdir, writeFile } from "node:fs/promises";
import type { DrawingStage } from "../shared/types";
import * as falApi from "./fal";
import { fetchImage } from "./stroke-guard";

const SAVE_FRAMES = process.env.SAVE_FRAMES !== "0" && !falApi.MOCK_MODE;
/** Rough guess before we've measured anything, ms. */
const DEFAULT_STEP_MS = 15000;

export class DrawingJob {
  stages: DrawingStage[] = [];
  error: string | null = null;
  done = false;
  plan: falApi.DrawingPlan | null = null;
  private cancelled = false;
  private listeners = new Set<() => void>();
  private startedAt = Date.now();
  private stepStartedAt = Date.now();
  private stepDurations: number[] = [];

  constructor(
    readonly word: string,
    readonly stageCount: number,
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

  private async run(): Promise<void> {
    const dir = `.logs/frames/${new Date().toISOString().replace(/[:.]/g, "-")}-${this.word.replace(/\s+/g, "-")}`;
    try {
      this.plan = await falApi.planDrawing(this.word, this.stageCount);
      if (this.cancelled) return;
      this.log(`plan ${((Date.now() - this.startedAt) / 1000).toFixed(1)}s: ${this.plan.depiction} | ${this.plan.parts.join(" → ")}`);
      this.stages = this.plan.parts.map((partLabel, index) => ({ index, partLabel, imageUrl: null }));
      if (SAVE_FRAMES) {
        await mkdir(dir, { recursive: true });
        await writeFile(`${dir}/plan.json`, JSON.stringify(this.plan, null, 2));
      }
      this.emit();

      let prevUrl: string | null = null;
      let prevBuf: Buffer | undefined;
      // A part the model couldn't add is carried into the next step, so later parts
      // still have what they attach to (e.g. no headstock without a neck).
      let carried: string | null = null;
      for (const stage of this.stages) {
        if (this.cancelled) return;
        this.stepStartedAt = Date.now();
        if (!prevUrl) {
          stage.imageUrl = await falApi.drawFirstStage(stage.partLabel, this.plan);
          prevBuf = SAVE_FRAMES ? await fetchImage(stage.imageUrl) : undefined;
        } else {
          const part: string = carried ? `${carried}; and ${stage.partLabel}` : stage.partLabel;
          const res = await falApi.addPart(prevUrl, part, stage.index + 1, {
            plan: this.plan,
            total: this.stages.length,
            prevBuffer: prevBuf,
          });
          stage.imageUrl = res.url;
          prevBuf = res.buffer;
          carried = res.skipped && stage.index < this.stages.length - 1 ? part : null;
          if (res.skipped) this.log(`step ${stage.index + 1} kept previous frame (model kept redrawing), carrying the part forward`);
        }
        const ms = Date.now() - this.stepStartedAt;
        this.stepDurations.push(ms);
        this.log(`step ${stage.index + 1}/${this.stages.length} ${(ms / 1000).toFixed(1)}s: ${stage.partLabel}`);
        if (SAVE_FRAMES && prevBuf) await writeFile(`${dir}/step-${stage.index + 1}.png`, prevBuf).catch(() => {});
        prevUrl = stage.imageUrl;
        this.emit();
      }
      this.log(`done in ${((Date.now() - this.startedAt) / 1000).toFixed(1)}s`);
    } catch (err) {
      this.error = (err as Error).message;
      console.error(`[drawing-job] "${this.word}":`, err);
    } finally {
      this.done = true;
      this.emit();
    }
  }
}
