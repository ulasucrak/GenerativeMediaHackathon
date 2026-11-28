/** Own SVG icons (no emoji in the UI). */
const p = { fill: "none", stroke: "#2a2140", strokeWidth: 2.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

export const IconDouble = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <rect x="3" y="6" width="11" height="13" rx="3" {...p} />
    <rect x="10" y="3" width="11" height="13" rx="3" {...p} fill="#fff" />
    <path d="M13.5 8l4 4M17.5 8l-4 4" {...p} />
  </svg>
);
export const IconPlay = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <circle cx="12" cy="12" r="9" {...p} />
    <path d="M10 8.5v7l6-3.5z" {...p} fill="#2a2140" />
  </svg>
);
export const IconSound = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" {...p} />
    <path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11" {...p} />
  </svg>
);
export const IconCrown = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
    <path d="M4 17l-1-9 5 4 4-6 4 6 5-4-1 9z" {...p} fill="#ffe58f" />
  </svg>
);
export const IconMute = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" {...p} />
    <path d="M16 9.5l5 5M21 9.5l-5 5" {...p} />
  </svg>
);
export const IconClock = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <circle cx="12" cy="13" r="8" {...p} />
    <path d="M12 9v4l2.5 2M9.5 3h5" {...p} />
  </svg>
);
