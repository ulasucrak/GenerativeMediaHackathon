"use client";
import { useEffect, useRef, useState } from "react";

/** Pie-slice countdown to `until`. Turns gum pink in the last 3 seconds. */
export function TimerRing({ until }: { until: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  const start = useRef<{ until: number | null; at: number }>({ until: null, at: Date.now() });
  if (start.current.until !== until) start.current = { until, at: Date.now() };

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, []);

  const total = until ? Math.max(1, until - start.current.at) : 1;
  const left = until ? Math.max(0, until - now) : 0;
  const frac = until ? left / total : 0;
  const secs = Math.ceil(left / 1000);
  const r = 16;
  const c = 2 * Math.PI * r;
  return (
    <svg className="ring" viewBox="0 0 40 40" aria-label={`${secs} saniye`}>
      <circle cx="20" cy="20" r="17" fill="#fff" stroke="#2a2140" strokeWidth="3" />
      <circle
        cx="20" cy="20" r={r / 2} fill="none"
        stroke={secs <= 3 ? "#ffb3d1" : "#ffb5a0"} strokeWidth={r}
        strokeDasharray={`${(c / 2) * frac} ${c}`} transform="rotate(-90 20 20)"
      />
      <text x="20" y="25" textAnchor="middle" fontFamily="Fredoka, sans-serif" fontWeight="700" fontSize="14" fill="#2a2140">
        {until ? secs : "–"}
      </text>
    </svg>
  );
}
