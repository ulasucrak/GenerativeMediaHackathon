/** Playful "AI is drawing" animation for an empty notebook page. */
export function DrawingLoader({ ready, total, label }: { ready: number; total: number; label?: string }) {
  return (
    <div className="loader">
      <svg viewBox="0 0 200 120" className="loader-art" aria-hidden>
        <path className="loader-line" d="M20 80 C 45 20, 70 20, 90 70 S 140 110, 180 40" />
        <g className="loader-pencil">
          <rect x="-6" y="-38" width="12" height="34" rx="2" fill="#ffe58f" stroke="#2a2140" strokeWidth="3" />
          <rect x="-6" y="-46" width="12" height="9" rx="2" fill="#ffb3d1" stroke="#2a2140" strokeWidth="3" />
          <path d="M-6 -4 L0 8 L6 -4 Z" fill="#fdfcff" stroke="#2a2140" strokeWidth="3" strokeLinejoin="round" />
        </g>
      </svg>
      <div className="loader-text">{label ?? "AI çiziyor…"}</div>
      <div className="loader-pips">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={i < ready ? "pip on" : "pip"} />
        ))}
        <span>
          {ready}/{total} parça hazır
        </span>
      </div>
    </div>
  );
}
