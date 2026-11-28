"use client";
/* eslint-disable @next/next/no-img-element */
import { useState } from "react";
import type { BoardPublic, JokerType, PlayerPublic } from "@/shared/types";

const JOKER_LABELS: Record<JokerType, string> = {
  doubleGuess: "Çift tahmin",
  animate: "Canlandır",
  audioHint: "Sesli ipucu",
};

interface Props {
  board: BoardPublic;
  me: PlayerPublic | undefined;
  title: string;
  canGuess: boolean;
  /** Shown in the footer when this player can't guess this board (e.g. own word). */
  idleHint?: string;
  onGuess: (guess: string) => Promise<boolean>;
  onJoker: (j: JokerType) => void;
}

/**
 * One word's drawing. Sized to fill its grid cell: the image takes all the
 * free height, header and footer have fixed heights so every board on screen
 * renders its drawing at the same size (no page scroll).
 * TODO: optionally render inside tldraw/Excalidraw for a hand-drawn canvas feel.
 */
export function Board({ board, me, title, canGuess, idleHint, onGuess, onJoker }: Props) {
  const [guess, setGuess] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const current = board.stages[board.stages.length - 1];

  const submit = async () => {
    if (!guess.trim()) return;
    const ok = await onGuess(guess);
    setFeedback(ok ? "Doğru! 🎉" : `“${guess.trim()}” yanlış`);
    setGuess("");
  };

  return (
    <div className="board">
      <div className="board-head">
        <strong>{title}</strong>
        <span className="badge">
          {board.revealedCount}/{board.totalStages}
        </span>
      </div>

      <div className="board-canvas">
        {board.videoUrl ? (
          <video src={board.videoUrl} autoPlay loop muted playsInline />
        ) : current?.imageUrl ? (
          <img src={current.imageUrl} alt="çizim" />
        ) : (
          <span className="muted">Çiziliyor…</span>
        )}
        {board.word && <div className="word-reveal">{board.word}</div>}
      </div>

      <div className="thumbs">
        {Array.from({ length: board.totalStages }, (_, i) => {
          const s = board.stages[i];
          return s?.imageUrl ? <img key={i} src={s.imageUrl} alt={`adım ${i + 1}`} /> : <span key={i} className="thumb-empty" />;
        })}
      </div>

      <div className="board-foot">
        {canGuess ? (
          <>
            <div className="row nowrap">
              <input
                value={guess}
                onChange={(e) => setGuess(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submit()}
                placeholder="Tahminin…"
                autoFocus
                style={{ flex: 1, minWidth: 0 }}
              />
              <button onClick={submit}>Tahmin et</button>
            </div>
            <div className="row nowrap">
              {(Object.keys(JOKER_LABELS) as JokerType[]).map((j) => (
                <button key={j} className="secondary small" disabled={!me?.jokersLeft.includes(j)} onClick={() => onJoker(j)}>
                  {JOKER_LABELS[j]}
                </button>
              ))}
              <span className="muted ellipsis">{feedback}</span>
            </div>
          </>
        ) : (
          <span className="muted">{idleHint}</span>
        )}
        {board.audioUrl && <audio src={board.audioUrl} controls autoPlay style={{ height: 28, width: "100%" }} />}
      </div>
    </div>
  );
}
