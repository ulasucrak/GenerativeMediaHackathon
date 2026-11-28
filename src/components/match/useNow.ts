"use client";
import { useEffect, useState } from "react";

/** Re-render every `ms` and return Date.now(). */
export function useNow(ms = 100): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** 0..1 progress of a phase given start/end epoch ms. */
export function phaseProgress(start: number, end: number | null, now: number): number {
  if (!end) return 0;
  return Math.min(1, Math.max(0, (now - start) / Math.max(1, end - start)));
}
