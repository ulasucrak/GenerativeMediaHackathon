"use client";
/**
 * Tiny synth sound effects with WebAudio (no audio files).
 * Browsers only allow audio after a user gesture; `unlockAudio()` is called on
 * the first click/keypress.
 */
let ctx: AudioContext | null = null;
let muted = false;

try {
  muted = typeof window !== "undefined" && localStorage.getItem("muted") === "1";
} catch {}

export function isMuted() {
  return muted;
}
export function setMuted(v: boolean) {
  muted = v;
  try {
    localStorage.setItem("muted", v ? "1" : "0");
  } catch {}
}

export function unlockAudio() {
  if (typeof window === "undefined") return;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = "sine", gain = 0.15) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + start;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const sfx = {
  /** Soft clock tick for the last seconds of a step. */
  tick: (urgent = false) => tone(urgent ? 1320 : 990, 0, 0.06, "square", 0.05),
  /** A new drawing part arrived. */
  newPart: () => {
    tone(660, 0, 0.12, "triangle");
    tone(990, 0.09, 0.18, "triangle");
  },
  /** Round starts. */
  start: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.1, 0.18, "triangle")),
  /** Correct guess / win. */
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.25, "triangle", 0.18)),
  /** Wrong guess. */
  wrong: () => {
    tone(220, 0, 0.18, "sawtooth", 0.07);
    tone(180, 0.12, 0.22, "sawtooth", 0.07);
  },
  /** Opponent guessed first. */
  lose: () => [392, 330, 262].forEach((f, i) => tone(f, i * 0.14, 0.25, "triangle", 0.12)),
  /** Joker used. */
  joker: () => {
    tone(880, 0, 0.08, "sine");
    tone(1175, 0.06, 0.12, "sine");
  },
};
