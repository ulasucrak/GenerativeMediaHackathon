/**
 * Generates one word's drawing chain in the background:
 * LLM splits the word into parts → stage 1 on a blank canvas → each next part
 * added onto the previous image.
 *
 * A full chain takes ~40-60s with the live models, so jobs start as early as
 * possible (as soon as a player locks in their word) and the round engine just
 * consumes whatever is ready.
 */
import type { DrawingStage } from "../shared/types";
import * as falApi from "./fal";

export class DrawingJob {
  stages: DrawingStage[] = [];
  error: string | null = null;
  done = false;
  private cancelled = false;
  private listeners = new Set<() => void>();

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

  private async run(): Promise<void> {
    try {
      const parts = await falApi.splitIntoParts(this.word, this.stageCount);
      if (this.cancelled) return;
      this.stages = parts.map((partLabel, index) => ({ index, partLabel, imageUrl: null }));
      this.emit();
      let prev: string | null = null;
      for (const stage of this.stages) {
        if (this.cancelled) return;
        stage.imageUrl = prev
          ? (await falApi.addPart(prev, stage.partLabel, stage.index + 1)).url
          : await falApi.drawFirstStage(stage.partLabel);
        prev = stage.imageUrl;
        this.emit();
      }
    } catch (err) {
      this.error = (err as Error).message;
      console.error(`[drawing-job] "${this.word}":`, err);
    } finally {
      this.done = true;
      this.emit();
    }
  }
}
