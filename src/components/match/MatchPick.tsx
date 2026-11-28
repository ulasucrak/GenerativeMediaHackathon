"use client";
/**
 * Match mode word pick (from tur-demo's "Kelimeni Seç"): draining red timer,
 * 3 suggestions or your own word, lock it in, see who has locked.
 */
import type { RoomState } from "@/shared/types";
import { Avatar } from "@/components/Avatar";
import { phaseProgress, useNow } from "./useNow";

export function MatchPick({
  state,
  playerId,
  myWord,
  suggestions,
  loadingWords,
  customWord,
  setCustomWord,
  suggest,
  pick,
  notice,
  autoFocus = true,
}: {
  state: RoomState;
  playerId: string | undefined;
  myWord: string | null;
  suggestions: string[];
  loadingWords: boolean;
  customWord: string;
  setCustomWord: (v: string) => void;
  suggest: () => void;
  pick: (w: string) => void;
  /** My last word could not be drawn: say so above the field. */
  notice?: string | null;
  /** Off on phones: focusing by itself would open the keyboard over the suggestions. */
  autoFocus?: boolean;
}) {
  const now = useNow(100);
  const m = state.match!;
  const left = 1 - phaseProgress(m.phaseStartedAt, m.phaseEndsAt, now);
  const secs = m.phaseEndsAt ? Math.max(0, Math.ceil((m.phaseEndsAt - now) / 1000)) : 0;
  const locked = !!playerId && m.lockedIds.includes(playerId);
  const intro = m.phase === "turIntro";

  return (
    <section className="matchpick">
      <h2 className="matchpick-title">{intro ? `Tur ${m.turNo}` : "Kelimeni seç"}</h2>
      {!intro && (
        <div className={`pick-timer${secs <= 5 ? " urgent" : ""}`}>
          <span className="timer-bar red">
            <span style={{ width: `${left * 100}%` }} />
          </span>
          <b>{secs} sn</b>
        </div>
      )}

      {locked && myWord ? (
        <div className="chunk card mint locked-card">
          <span className="disp">Kelimen kilitlendi, AI çizmeye başladı</span>
          <span className="locked-word">{myWord.toLocaleUpperCase("tr")}</span>
          <button className="btn white sm" onClick={() => setCustomWord(myWord)}>
            Değiştirmek için aşağıya yeni kelime yaz
          </button>
        </div>
      ) : (
        <p className="disp center">Rakibin, AI&apos;ın bu kelimeden çizdiği resmi tahmin edecek. Çizilebilir bir şey seç!</p>
      )}

      {!intro && (
        <div className="chunk card peach pick-card">
          {notice && <p className="error-text">{notice}</p>}
          <button className="btn white" onClick={suggest} disabled={loadingWords}>
            {loadingWords ? "Öneriliyor…" : suggestions.length ? "Başka öner" : "3 kelime öner"}
          </button>
          <div className="row wrap">
            {suggestions.map((w) => (
              <button key={w} className={myWord === w ? "btn sm" : "btn sm white"} onClick={() => pick(w)}>
                {w}
              </button>
            ))}
          </div>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              pick(customWord);
            }}
          >
            <input
              className="input grow"
              value={customWord}
              onChange={(e) => setCustomWord(e.target.value)}
              placeholder="ya da kendin yaz"
              maxLength={40}
              autoFocus={autoFocus}
              enterKeyHint="done"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              // Once the keyboard is up, make sure the field is in the visible part.
              onFocus={(e) => {
                const el = e.currentTarget;
                setTimeout(() => el.scrollIntoView({ block: "center", behavior: "smooth" }), 300);
              }}
            />
            <button className="btn" disabled={!customWord.trim()}>
              Kilitle
            </button>
          </form>
        </div>
      )}

      <ul className="lock-status">
        {state.players.map((pl) => (
          <li key={pl.id}>
            <Avatar seed={pl.id} avatar={pl.avatar} size={28} me={pl.id === playerId} />
            <span className="ellipsis">{pl.id === playerId ? "Sen" : pl.name}</span>
            <span className={m.lockedIds.includes(pl.id) ? "pill lock on" : "pill lock"}>
              {m.lockedIds.includes(pl.id) ? "Kilitledi" : "Seçiyor…"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
