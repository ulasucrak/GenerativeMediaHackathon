/** Pastel yarn-ball character. Face varies by seed (player id). */
const COLORS = ["#ffb5a0", "#9ee6c5", "#ffe58f", "#cdbbff", "#ffb3d1", "#a9d4ff"];

function hash(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h);
}

export function Avatar({ seed, size = 40, me = false, color }: { seed: string; size?: number; me?: boolean; color?: string }) {
  const h = hash(seed);
  const fill = color ?? COLORS[h % COLORS.length];
  const eyes = h % 3;
  const mouth = (h >> 3) % 3;
  return (
    <svg className={me ? "avatar me" : "avatar"} width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <circle cx="24" cy="25" r="20" fill={fill} stroke="#2a2140" strokeWidth="3" />
      <path d="M10 20c6-4 12 2 18-2s8-3 10 0M9 30c7 3 14-3 20 1s7 2 10-1" fill="none" stroke="#2a2140" strokeWidth="1.5" opacity="0.35" />
      {eyes === 0 && (
        <>
          <circle cx="18" cy="23" r="2.6" fill="#2a2140" />
          <circle cx="30" cy="23" r="2.6" fill="#2a2140" />
        </>
      )}
      {eyes === 1 && <path d="M15 23q3-3 6 0M27 23q3-3 6 0" fill="none" stroke="#2a2140" strokeWidth="2.6" strokeLinecap="round" />}
      {eyes === 2 && (
        <>
          <circle cx="18" cy="23" r="3.4" fill="#fff" stroke="#2a2140" strokeWidth="2" />
          <circle cx="30" cy="23" r="3.4" fill="#fff" stroke="#2a2140" strokeWidth="2" />
          <circle cx="18.5" cy="23.5" r="1.5" fill="#2a2140" />
          <circle cx="30.5" cy="23.5" r="1.5" fill="#2a2140" />
        </>
      )}
      {mouth === 0 && <path d="M19 31q5 4 10 0" fill="none" stroke="#2a2140" strokeWidth="2.6" strokeLinecap="round" />}
      {mouth === 1 && <ellipse cx="24" cy="32" rx="3" ry="2.4" fill="#2a2140" />}
      {mouth === 2 && <path d="M20 31h8" stroke="#2a2140" strokeWidth="2.6" strokeLinecap="round" />}
    </svg>
  );
}
