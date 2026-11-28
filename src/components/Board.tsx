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
  onGuess: (guess: string) => Promise<boolean>;
  onJoker: (j: JokerType) => void;
  /** Compact variant (e.g. your own word in a duel). */
  small?: boolean;
}

/**
 * Shows the drawing stages for one word.
 * TODO: optionally render inside tldraw/Excalidraw for a hand-drawn canvas feel.
 */
export function Board({ board, me, title, canGuess, onGuess, onJoker, small }: Props) {
  const [guess, setGuess] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const current = board.stages[board.stages.length - 1];

  const submit = async () => {
    if (!guess.trim()) return;
    const ok = await onGuess(guess);
    setFeedback(ok ? "Doğru! 🎉" : `“${guess.trim()}” yanlış, tekrar dene`);
    setGuess("");
  };

  return (
    <div className={small ? "card small" : "card"}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <strong>{title}</strong>
        <span className="badge">
          {board.revealedCount}/{board.totalStages}
        </span>
      </div>

      {board.videoUrl ? (
        <video src={board.videoUrl} className="stage-img" autoPlay loop muted playsInline style={{ marginTop: 8 }} />
      ) : current?.imageUrl ? (
        <img src={current.imageUrl} className="stage-img" alt="çizim" style={{ marginTop: 8 }} />
      ) : (
        <div className="stage-img row" style={{ justifyContent: "center", marginTop: 8 }}>
          <span className="muted">Çiziliyor…</span>
        </div>
      )}

      {board.audioUrl && <audio src={board.audioUrl} controls autoPlay style={{ width: "100%", marginTop: 8 }} />}

      {board.word && (
        <p>
          Kelime: <strong>{board.word}</strong>
        </p>
      )}

      {canGuess && (
        <>
          <div className="row" style={{ marginTop: 12 }}>
            <input
              value={guess}
              onChange={(e) => setGuess(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              placeholder="Tahminin…"
              autoFocus
              style={{ flex: 1 }}
            />
            <button onClick={submit}>Tahmin et</button>
          </div>
          {feedback && <p className="muted">{feedback}</p>}
          <div className="row" style={{ marginTop: 8 }}>
            {(Object.keys(JOKER_LABELS) as JokerType[]).map((j) => (
              <button
                key={j}
                className="secondary"
                disabled={!me?.jokersLeft.includes(j)}
                onClick={() => onJoker(j)}
              >
                {JOKER_LABELS[j]}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="thumbs">
        {board.stages.map((s) => s.imageUrl && <img key={s.index} src={s.imageUrl} alt={`adım ${s.index + 1}`} />)}
      </div>
    </div>
  );
}
