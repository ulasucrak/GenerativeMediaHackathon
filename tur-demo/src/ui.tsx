import { useEffect, useState } from "react";
import type { PlayerPublic, Temperature } from "../shared/protocol.ts";

export function Avatar({ player, size = 40, ring }: { player: PlayerPublic; size?: number; ring?: boolean }) {
  return (
    <span
      className={`avatar${player.connected ? "" : " offline"}${ring ? " ring" : ""}`}
      style={{ width: size, height: size, fontSize: size * 0.45, background: player.color }}
      title={player.name}
    >
      {[...player.name][0]?.toLocaleUpperCase("tr")}
      {player.isHost && <span className="crown" aria-label="oda sahibi">♛</span>}
    </span>
  );
}

/**
 * Süre çubuğu. mode:
 *  - "drain-red": kırmızı, azalır (kelime seçimi)
 *  - "drain-heat": sarıdan kırmızıya döner, azalır (tahmin)
 *  - "fill": dolan hazırlık çubuğu (round intro)
 *  - "busy": belirsiz (görseller çiziliyor)
 */
export function TimerBar({ progress, mode, label }: { progress: number; mode: "drain-red" | "drain-heat" | "fill" | "busy"; label?: string }) {
  const p = Math.min(1, Math.max(0, progress));
  const width = mode === "fill" ? p : 1 - p;
  // sarı (48°) → kırmızı (0°)
  const color = mode === "drain-heat" ? `hsl(${48 * (1 - p)}, 95%, ${55 - 6 * p}%)` : mode === "drain-red" ? "var(--red)" : "var(--ink)";
  return (
    <div className={`timerbar ${mode}`} role="progressbar" aria-valuenow={Math.round(width * 100)} aria-label={label}>
      {mode === "busy" ? <div className="busy-stripes" /> : <div className="fill" style={{ width: `${width * 100}%`, background: color }} />}
    </div>
  );
}

/** "Yapay zekâ çiziyor" kalem animasyonu */
export function PencilLoader({ label }: { label: string }) {
  return (
    <div className="pencil-loader">
      <svg viewBox="0 0 200 120" aria-hidden="true">
        <path className="scribble" d="M20 90 C 40 40, 60 100, 80 60 S 120 20, 140 70 S 170 100, 185 50" />
        <g className="pencil">
          <rect x="-6" y="-46" width="12" height="40" rx="2" fill="var(--yellow)" stroke="var(--ink)" strokeWidth="3" />
          <rect x="-6" y="-54" width="12" height="9" rx="2" fill="#ff8fa3" stroke="var(--ink)" strokeWidth="3" />
          <path d="M-6 -6 L0 6 L6 -6 Z" fill="#f3d9b1" stroke="var(--ink)" strokeWidth="3" strokeLinejoin="round" />
          <path d="M-2 1 L0 6 L2 1 Z" fill="var(--ink)" />
        </g>
      </svg>
      <span>{label}</span>
    </div>
  );
}

export const TEMPERATURE: Record<Temperature, { emoji: string; label: string }> = {
  freezing: { emoji: "🧊", label: "Buz gibi" },
  cold: { emoji: "❄️", label: "Soğuk" },
  warm: { emoji: "🌤️", label: "Ilık" },
  hot: { emoji: "🔥", label: "Sıcak" },
  burning: { emoji: "🌋", label: "Çok sıcak!" },
};

export function TempChip({ t }: { t: Temperature }) {
  return (
    <span className={`temp temp-${t}`}>
      {TEMPERATURE[t].emoji} {TEMPERATURE[t].label}
    </span>
  );
}

export function Toast({ toast }: { toast: { id: number; text: string } | null }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!toast) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), 2800);
    return () => clearTimeout(t);
  }, [toast]);
  if (!toast) return null;
  return (
    <div className={`toast${visible ? " show" : ""}`} role="status">
      {toast.text}
    </div>
  );
}
