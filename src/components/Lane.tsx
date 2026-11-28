"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import { DrawingLoader } from "./DrawingLoader";
import type { BoardPublic, PlayerPublic } from "@/shared/types";
import { Avatar } from "./Avatar";
import { LetterTiles } from "./LetterTiles";

interface Props {
  board: BoardPublic;
  color: "peach" | "mint";
  /** Whose lane this is (the guesser of this drawing). */
  player: PlayerPublic | undefined;
  isMe: boolean;
  role: string;
  /** Word to print on the tiles before the reveal (your own word). */
  knownWord?: string | null;
  guessesLabel: string;
  winText?: string | null;
  /** Show hint joker results (only on the lane of the drawing you guess). */
  showJokerResults?: boolean;
  /** Match mode follows tur-demo: no letter tiles (team decision). */
  hideTiles?: boolean;
  /** Number shown big in the header (tur wins in a match, points otherwise). */
  scoreValue?: number;
}

/** One player's lane: header, AI notebook with step pips, letter tiles, guess chips. */
export function Lane({ board, color, player, isMe, role, knownWord, guessesLabel, winText, showJokerResults, hideTiles, scoreValue }: Props) {
  const current = board.stages[board.stages.length - 1];
  const audio = useRef<HTMLAudioElement>(null);
  // Flash "Yeni parça!" when a new step appears (not on the first one).
  const [flashKey, setFlashKey] = useState(0);
  const seen = useRef(board.revealedCount);
  useEffect(() => {
    if (board.revealedCount > seen.current && board.revealedCount > 1 && !board.word) setFlashKey((k) => k + 1);
    seen.current = board.revealedCount;
  }, [board.revealedCount, board.word]);
  const finished = !!board.word;
  const holes = 9;
  return (
    <section className={`lane chunk ${color}`}>
      <div className="lane-head">
        <Avatar seed={player?.id ?? "ai"} me={isMe} size={44} />
        <div className="ellipsis">
          <div className="lane-name ellipsis">{isMe ? `Sen · ${player?.name ?? ""}` : player?.name ?? "AI"}</div>
          <div className="lane-role">{role}</div>
        </div>
        <div className="lane-score">{scoreValue ?? player?.score ?? 0}</div>
      </div>

      <div className={flashKey ? "pad flash" : "pad"} key={flashKey}>
        <div className="pad-holes">
          {Array.from({ length: holes }, (_, i) => (
            <span key={i} />
          ))}
        </div>
        <div className="pad-art">
          {current?.imageUrl ? (
            <img src={current.imageUrl} alt="AI çizimi" />
          ) : (
            <DrawingLoader ready={board.readyCount} total={board.totalStages} label={board.genStatus} />
          )}
        </div>
        <div className="pips">
          {Array.from({ length: board.totalStages }, (_, i) => (
            <span key={i} className={i < board.revealedCount ? "pip on" : "pip"} />
          ))}
          <span className="label">
            Adım {board.revealedCount}/{board.totalStages}
          </span>
        </div>
        {winText && (
          <div className="win-layer">
            <div className="badge-win">{winText}</div>
          </div>
        )}
      </div>

      {hideTiles ? (
        <div className="tiles">
          {board.word || knownWord ? <span className="tile-word">{(board.word ?? knownWord)!.toLocaleUpperCase("tr")}</span> : null}
        </div>
      ) : (
        <LetterTiles pattern={board.wordPattern} word={board.word ?? knownWord} open={finished} />
      )}

      <div className="chips">
        {showJokerResults && board.hintText ? (
          <span className="hint-bubble who" style={{ marginRight: "auto", flex: "0 1 auto" }}>
            {board.audioUrl && (
              <>
                <audio ref={audio} src={board.audioUrl} autoPlay />
                <button className="btn sm" onClick={() => audio.current?.play()} aria-label="İpucunu dinle">
                  Dinle
                </button>
              </>
            )}
            <span className="ellipsis">İpucu: {board.hintText}</span>
          </span>
        ) : (
          <span className="who">{guessesLabel}</span>
        )}
        {board.guesses.slice(-8).map((g, i) => (
          <span key={`${board.guesses.length - 8 + i}-${g.text}`} className="chip">
            {g.text}
          </span>
        ))}
      </div>
    </section>
  );
}
