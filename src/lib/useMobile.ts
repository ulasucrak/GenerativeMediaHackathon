"use client";
import { useEffect, useState } from "react";

/** Phones (portrait, or landscape with a short screen) get the dedicated mobile layout. */
const MOBILE_QUERY = "(max-width: 760px), (pointer: coarse) and (max-height: 520px)";

export function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const update = () => setMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return mobile;
}

/**
 * Tracks the visible part of the screen (shrinks when the on-screen keyboard opens)
 * and exposes it as CSS vars --vvh / --vvt so a fixed layout can sit above the keyboard.
 * Returns true while the keyboard seems to be open.
 */
export function useVisualViewport(): boolean {
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    // Tallest height seen per orientation = screen without keyboard (Android may shrink innerHeight too).
    const tallest: Record<string, number> = {};
    const update = () => {
      const h = vv?.height ?? window.innerHeight;
      root.style.setProperty("--vvh", `${h}px`);
      root.style.setProperty("--vvt", `${vv?.offsetTop ?? 0}px`);
      const o = window.innerWidth > window.innerHeight + 150 ? "land" : "port";
      tallest[o] = Math.max(tallest[o] ?? 0, h, window.innerHeight);
      setKeyboard(h < tallest[o] * 0.75);
    };
    update();
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      root.style.removeProperty("--vvh");
      root.style.removeProperty("--vvt");
    };
  }, []);
  return keyboard;
}
