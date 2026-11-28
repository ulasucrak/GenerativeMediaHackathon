"use client";
import { useEffect, useState } from "react";

/** Seconds left until `until` (epoch ms), ticking every 250ms. */
export function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const left = Math.ceil((until - now) / 1000);
  return <strong>{left > 0 ? `${left} sn` : "birazdan"}</strong>;
}
