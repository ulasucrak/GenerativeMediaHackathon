"use client";
import { useEffect, useRef, useState } from "react";
import { sfx } from "@/lib/sound";

/**
 * Big, readable step timer: a ring with seconds plus a draining bar.
 * Turns gum pink and ticks in the last 3 seconds.
 */
export function StepTimer({ until, label }: { until: number | null; label: string }) {
  const [now, setNow] = useState(() => Date.now());
  const start = useRef<{ until: number | null; at: number }>({ until: null, at: Date.now() });
  if (start.current.until !== until) start.current = { until, at: Date.now() };
  const lastTick = useRef<number | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);

  const total = until ? Math.max(1, until - start.current.at) : 1;
  const left = until ? Math.max(0, until - now) : 0;
  const frac = until ? left / total : 0;
  const secs = Math.ceil(left / 1000);
  const urgent = !!until && secs <= 3 && secs > 0;

  useEffect(() => {
    if (urgent && lastTick.current !== secs) {
      lastTick.current = secs;
      sfx.tick(secs === 1);
    }
    if (!urgent) lastTick.current = null;
  }, [secs, urgent]);

  const r = 22;
  const c = 2 * Math.PI * r;
  return (
    <div className={`step-timer${urgent ? " urgent" : ""}`}>
      <svg className="ring-lg" viewBox="0 0 56 56" aria-label={`${secs} saniye`}>
        <circle cx="28" cy="28" r="25" fill="#fff" stroke="#2a2140" strokeWidth="3" />
        <circle
          cx="28" cy="28" r={r / 2} fill="none"
          stroke={urgent ? "#ffb3d1" : "#ffb5a0"} strokeWidth={r}
          strokeDasharray={`${(c / 2) * frac} ${c}`} transform="rotate(-90 28 28)"
        />
        <text x="28" y="34" textAnchor="middle" fontFamily="Fredoka, sans-serif" fontWeight="700" fontSize="18" fill="#2a2140">
          {until ? secs : "–"}
        </text>
      </svg>
      <div className="timer-col">
        <span className="timer-label">{label}</span>
        <span className="timer-bar">
          <span style={{ width: `${frac * 100}%` }} />
        </span>
      </div>
    </div>
  );
}
