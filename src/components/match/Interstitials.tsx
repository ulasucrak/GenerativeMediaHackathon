"use client";
/**
 * Between-round scenes, ported from tur-demo and restyled in Pastel Arena:
 *  - TurIntro: big "Tur N", VS with avatars and tur wins (match mode)
 *  - StepIntro: "Adım N" flies in and up when a new step opens
 *  - Curtain: drapes close at the end of a tur/round, card with result, score and words
 */
import { useEffect, useRef, useState } from "react";
import type { PlayerPublic, RoomState } from "@/shared/types";
import { Avatar } from "@/components/Avatar";
import { phaseProgress, useNow } from "./useNow";
import { EduInfo } from "@/components/edu/EduInfo";

interface Props {
  state: RoomState;
  playerId: string | undefined;
  isHost: boolean;
  onNext: () => void;
  /** Leave the room and go back to the home page. */
  onLeave?: () => void;
  /** Edu mode: back to the topic menu. */
  onMenu?: () => void;
}

export function Interstitials(p: Props) {
  return (
    <>
      {p.state.match?.phase === "turIntro" && <TurIntro key={`t${p.state.match.turNo}`} {...p} />}
      <StepIntro {...p} />
      <Curtain {...p} />
    </>
  );
}

const winsOf = (state: RoomState, pl: PlayerPublic) => state.match?.wins[pl.id] ?? pl.score;

function TurIntro({ state }: Props) {
  const m = state.match!;
  const dur = m.phaseEndsAt ? m.phaseEndsAt - m.phaseStartedAt : 3500;
  const delay = -Math.max(0, Date.now() - m.phaseStartedAt);
  return (
    <div className="intro-overlay" style={{ "--dur": `${dur}ms`, "--delay": `${delay}ms` } as React.CSSProperties}>
      <div className="intro-title fly">Tur {m.turNo}</div>
      <div className="versus pop">
        {state.players.map((pl, i) => (
          <div className="versus-item" key={pl.id}>
            {i > 0 && <span className="vs-badge">VS</span>}
            <div className="versus-player">
              <Avatar seed={pl.id} avatar={pl.avatar} size={76} />
              <span>{pl.name}</span>
              <b className="versus-score">{winsOf(state, pl)}</b>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Shows briefly whenever the drawing you guess gets a new step. */
function StepIntro({ state, playerId }: Props) {
  const target = state.boards.find((b) => !!playerId && b.guesserIds.includes(playerId)) ?? state.boards[0];
  const step = state.phase === "revealing" ? (target?.revealedCount ?? 0) : 0;
  const [shown, setShown] = useState<number | null>(null);
  const last = useRef(0);
  useEffect(() => {
    if (step > last.current && step >= 1) {
      setShown(step);
      const t = setTimeout(() => setShown(null), 1500);
      last.current = step;
      return () => clearTimeout(t);
    }
    if (step === 0) last.current = 0;
  }, [step]);
  if (!shown || !target) return null;
  return (
    <div className="intro-overlay soft" style={{ "--dur": "1500ms", "--delay": "0ms" } as React.CSSProperties}>
      <div className="intro-title fly small-fly">
        Adım {shown}
      </div>
    </div>
  );
}

function Curtain({ state, playerId, isHost, onNext, onLeave, onMenu }: Props) {
  const edu = state.mode === "edu";
  const now = useNow(200);
  const m = state.match;
  // Match: the server decides when the curtain closes. Other modes: shortly after the round ends.
  const [peek, setPeek] = useState(false);
  const [lateClose, setLateClose] = useState(false);
  useEffect(() => {
    setPeek(false);
    if (m || state.phase !== "finished") return setLateClose(false);
    const t = setTimeout(() => setLateClose(true), 2500);
    return () => clearTimeout(t);
  }, [state.phase, state.round, m]);
  const closed = (m ? m.phase === "turEnd" || m.phase === "matchEnd" : lateClose) && !peek;
  const matchEnd = m?.phase === "matchEnd";

  const players = state.players;
  const me = players.find((x) => x.id === playerId);
  const winnerId = m ? m.lastTur?.winnerId : state.winnerIds[0];
  const winner = players.find((x) => x.id === winnerId);
  const champ = m?.matchWinnerId ? players.find((x) => x.id === m.matchWinnerId) : undefined;
  const step = m?.lastTur?.step ?? state.boards.find((b) => b.solvedBy === winnerId)?.revealedCount ?? 0;
  const stepWord = "Adım";
  const sentence = winner
    ? `${winner.id === playerId ? "Sen" : winner.name}, ${stepWord} ${step}'${locSuffix(step)} bildi${winner.id === playerId ? "n" : ""}!`
    : edu
      ? "Bu sefer olmadı. Doğru cevap aşağıda."
      : "Kimse bilemedi, berabere";
  const title = matchEnd
    ? champ
      ? champ.id === playerId
        ? "Maçı kazandın!"
        : `Maçı ${champ.name} kazandı!`
      : "Maç berabere!"
    : m
      ? `Tur ${m.lastTur?.turNo ?? m.turNo} bitti`
      : winner?.id === playerId
        ? edu
          ? "Bildin!"
          : "Kazandın!"
        : "Tur bitti";

  return (
    <>
      <div className={`curtain${closed ? " closed" : ""}`} aria-hidden={!closed}>
        <div className="drape left" />
        <div className="drape right" />
        <div className="valance" />
        {closed && (
          <div className="curtain-card chunk" key={`${m?.phase}-${m?.turNo}-${state.round}`}>
            {matchEnd && <Trophy />}
            <h2 className="curtain-title">{title}</h2>
            {!matchEnd && <p className="curtain-sub">{sentence}</p>}
            <div className="final-score">
              {players.slice(0, 4).map((pl, i) => (
                <div className="fs-item" key={pl.id}>
                  {i > 0 && players.length === 2 && <span className="fs-dash">–</span>}
                  <div className={`fs-player${pl.id === winnerId && !matchEnd ? " won" : ""}${pl.id === m?.matchWinnerId ? " champ" : ""}`}>
                    <Avatar seed={pl.id} avatar={pl.avatar} size={60} me={pl.id === me?.id} />
                    <span>{pl.name}</span>
                    <b>{winsOf(state, pl)}</b>
                  </div>
                </div>
              ))}
            </div>
            <ul className="revealed">
              {state.boards.map((b) => (
                <li key={b.id}>
                  <span>{b.ownerId === "ai" ? (edu ? "Kelime" : "AI") : players.find((x) => x.id === b.ownerId)?.name}</span>
                  <b>{b.word?.toLocaleUpperCase("tr")}</b>
                </li>
              ))}
            </ul>
            <EduInfo state={state} />
            {m?.phase === "turEnd" ? (
              <div className="next-bar">
                <span className="timer-bar">
                  <span style={{ width: `${phaseProgress(m.phaseStartedAt, m.phaseEndsAt, now) * 100}%` }} />
                </span>
                <span>Tur {m.turNo + 1} başlıyor…</span>
              </div>
            ) : (
              <div className="row wrap" style={{ justifyContent: "center" }}>
                {isHost ? (
                  <button className="btn" onClick={onNext}>
                    {matchEnd ? "Rövanş" : edu ? "Sonraki kelime" : "Yeni tur"}
                  </button>
                ) : (
                  <p className="disp">Oda sahibi {matchEnd ? "rövanşı" : "yeni turu"} başlatacak</p>
                )}
              </div>
            )}
            <div className="row wrap" style={{ justifyContent: "center" }}>
              <button className="btn white sm" onClick={() => setPeek(true)}>
                Çizimlere bak
              </button>
              {edu && onMenu && (
                <button className="btn white sm" onClick={onMenu}>
                  Konu değiştir
                </button>
              )}
              {onLeave && m?.phase !== "turEnd" && (
                <button className="btn white sm" onClick={onLeave}>
                  Odadan çık
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {peek && (m ? m.phase === "turEnd" || m.phase === "matchEnd" : state.phase === "finished") && (
        <button className="btn sm peek-close" onClick={() => setPeek(false)}>
          Sonuca dön
        </button>
      )}
    </>
  );
}

function Trophy() {
  return (
    <svg className="trophy" viewBox="0 0 64 64" width="72" height="72" aria-hidden>
      <path d="M20 10h24v14a12 12 0 01-24 0z" fill="#ffe58f" stroke="#2a2140" strokeWidth="3" strokeLinejoin="round" />
      <path d="M20 14h-8a8 8 0 008 10M44 14h8a8 8 0 01-8 10" fill="none" stroke="#2a2140" strokeWidth="3" strokeLinecap="round" />
      <path d="M28 36h8v8h-8zM22 48h20v6H22z" fill="#ffb3d1" stroke="#2a2140" strokeWidth="3" strokeLinejoin="round" />
      <path d="M32 16l2 4 4.5.5-3.3 3 .9 4.5-4.1-2.3-4.1 2.3.9-4.5-3.3-3 4.5-.5z" fill="#fff" stroke="#2a2140" strokeWidth="1.5" />
    </svg>
  );
}

/** Turkish locative suffix after a digit: 1'de, 3'te, 6'da… */
function locSuffix(n: number): string {
  return ["da", "de", "de", "te", "te", "te", "da", "de", "de", "da"][n % 10];
}
