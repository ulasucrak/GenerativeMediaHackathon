import type { PlayerPublic } from "@/shared/types";
import { Avatar } from "@/components/Avatar";

/**
 * Score strip for the top bar (ported from tur-demo, Pastel Arena styling):
 * duel/match → "Sen 🟠 1 – 0 🟢 Ece", party → small avatar + score chips.
 * `value` picks what is counted (tur wins in a match, points otherwise).
 */
export function Scoreboard({
  players,
  meId,
  value,
  compact = false,
}: {
  players: PlayerPublic[];
  meId: string | undefined;
  value: (p: PlayerPublic) => number;
  compact?: boolean;
}) {
  if (players.length === 2) {
    // me first
    const [a, b] = players[1]?.id === meId ? [players[1], players[0]] : players;
    return (
      <div className={`scoreboard${compact ? " compact" : ""}`} aria-label="Skor">
        <span className="sb-side">
          <Avatar seed={a.id} avatar={a.avatar} size={compact ? 26 : 32} me={a.id === meId} />
          {!compact && <span className="sb-name ellipsis">{a.id === meId ? "Sen" : a.name}</span>}
        </span>
        <span className="sb-nums">
          <b>{value(a)}</b>
          <span>–</span>
          <b>{value(b)}</b>
        </span>
        <span className="sb-side right">
          {!compact && <span className="sb-name ellipsis">{b.id === meId ? "Sen" : b.name}</span>}
          <Avatar seed={b.id} avatar={b.avatar} size={compact ? 26 : 32} me={b.id === meId} />
        </span>
      </div>
    );
  }
  return (
    <div className="scoreboard many" aria-label="Skor">
      {[...players]
        .sort((x, y) => value(y) - value(x))
        .slice(0, compact ? 3 : 5)
        .map((p) => (
          <span key={p.id} className="sb-mini">
            <Avatar seed={p.id} avatar={p.avatar} size={24} me={p.id === meId} />
            <b>{value(p)}</b>
          </span>
        ))}
    </div>
  );
}
