"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import type { BoardPublic } from "@/shared/types";
import { DrawingLoader } from "./DrawingLoader";

/** Wait for the "Adım N" title to start leaving before the pencil comes in. */
const SCRIBBLE_DELAY_MS = 400;
/** How long the pencil scribbles over the old drawing before the new step shows. */
const SCRIBBLE_MS = 750;
/** Fade-in of the new step on top of the old one. */
const REVEAL_MS = 450;

const SCRIBBLE_PATH = "M38 66 L156 50 L50 84 L164 74 L44 106 L168 98 L52 128 L160 122 L70 146 L150 142";

type Phase = "idle" | "scribble" | "reveal";

/**
 * Shows `url`; when it changes, the old picture stays until the new one has loaded.
 * With `animate` a short scribble plays over the old picture and the new one fades
 * in on top of it, so the paper is never blank between steps.
 */
function useStagedImage(url: string | undefined, animate: boolean) {
  const [base, setBase] = useState<string | undefined>(undefined);
  const [incoming, setIncoming] = useState<string | undefined>(undefined);
  const [phase, setPhase] = useState<Phase>("idle");
  const baseRef = useRef<string | undefined>(undefined);
  const animateRef = useRef(animate);
  animateRef.current = animate;

  useEffect(() => {
    const commit = (u: string | undefined) => {
      baseRef.current = u;
      setBase(u);
      setIncoming(undefined);
      setPhase("idle");
    };
    if (!url || url === baseRef.current) {
      commit(url);
      return;
    }
    let cancelled = false;
    const timers: number[] = [];
    const img = new Image();
    const start = () => {
      if (cancelled) return;
      if (!baseRef.current || !animateRef.current) return commit(url);
      timers.push(
        window.setTimeout(() => {
          setIncoming(url);
          setPhase("scribble");
        }, SCRIBBLE_DELAY_MS),
      );
      timers.push(window.setTimeout(() => setPhase("reveal"), SCRIBBLE_DELAY_MS + SCRIBBLE_MS));
      timers.push(window.setTimeout(() => commit(url), SCRIBBLE_DELAY_MS + SCRIBBLE_MS + REVEAL_MS));
    };
    img.onload = start;
    img.onerror = start;
    img.src = url;
    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
      img.onload = null;
      img.onerror = null;
    };
  }, [url]);

  return { base, incoming, phase };
}

interface Props {
  board: BoardPublic;
  /** Arrow buttons to look back at earlier steps (only on the drawing you guess). */
  browsable?: boolean;
  loaderLabel?: string;
}

/** The drawing on the notebook page: step transition, and optional step-by-step history. */
export function PadArt({ board, browsable, loaderLabel }: Props) {
  const stages = board.stages.filter((s) => s.imageUrl);
  const last = stages.length - 1;
  // null = follow the newest step; a number = looking at an earlier step.
  const [view, setView] = useState<number | null>(null);
  // A new step (or a new board) always brings you back to the newest drawing.
  useEffect(() => setView(null), [board.id, board.revealedCount]);

  const index = view === null ? last : Math.min(view, last);
  const url = stages[index]?.imageUrl ?? undefined;
  const { base, incoming, phase } = useStagedImage(url, view === null);

  if (!base && !url) return <DrawingLoader ready={board.readyCount} total={board.totalStages} label={loaderLabel} />;

  const go = (to: number) => setView(to >= last ? null : Math.max(0, to));
  const showNav = !!browsable && last > 0;

  return (
    <div className="pad-stack">
      {base && <img key={base} src={base} alt="AI çizimi" className="pad-img" draggable={false} />}
      {incoming && <img key={incoming} src={incoming} alt="" className={phase === "reveal" ? "pad-img incoming on" : "pad-img incoming"} draggable={false} />}
      {phase !== "idle" && (
        <svg viewBox="0 0 200 200" className={phase === "reveal" ? "scribble out" : "scribble"} aria-hidden>
          <path className="scribble-line" d={SCRIBBLE_PATH} pathLength={100} />
          <g className="scribble-pencil" style={{ offsetPath: `path("${SCRIBBLE_PATH}")` }}>
            <rect x="-5" y="-34" width="10" height="30" rx="2" fill="#cdbbff" stroke="#2a2140" strokeWidth="2.5" />
            <path d="M-5 -4 L0 7 L5 -4 Z" fill="#fdfcff" stroke="#2a2140" strokeWidth="2.5" strokeLinejoin="round" />
          </g>
        </svg>
      )}
      {showNav && (
        <>
          <button type="button" className="pad-nav prev" onClick={() => go(index - 1)} disabled={index <= 0} aria-label="Önceki adım">
            ‹
          </button>
          <button type="button" className="pad-nav next" onClick={() => go(index + 1)} disabled={index >= last} aria-label="Sonraki adım">
            ›
          </button>
          {view !== null && index < last && (
            <button type="button" className="pad-tag" onClick={() => setView(null)}>
              Adım {index + 1}/{last + 1} · son adıma dön
            </button>
          )}
        </>
      )}
    </div>
  );
}
