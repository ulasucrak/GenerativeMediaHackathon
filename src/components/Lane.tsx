"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import type { BoardPublic, PlayerPublic } from "@/shared/types";
import { Avatar } from "./Avatar";
import { GuessChip } from "./GuessChip";
import { PadArt } from "./PadArt";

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
  /** Arrow buttons to look back at earlier steps (the drawing you guess). */
  browsable?: boolean;
  /** Number shown big in the header (tur wins in a match, points otherwise). */
  scoreValue?: number;
}

/** One player's lane: header, AI notebook with step pips, the word once known, guess chips. */
export function Lane({ board, color, player, isMe, role, knownWord, guessesLabel, winText, showJokerResults, browsable, scoreValue }: Props) {
  const audio = useRef<HTMLAudioElement>(null);
  // Flash "Yeni parça!" when a new step appears (not on the first one).
  const [flashKey, setFlashKey] = useState(0);
  const seen = useRef(board.revealedCount);
  useEffect(() => {
    if (board.revealedCount > seen.current && board.revealedCount > 1 && !board.word) setFlashKey((k) => k + 1);
    seen.current = board.revealedCount;
  }, [board.revealedCount, board.word]);
  const shownWord = board.word ?? knownWord;
  const holes = 9;
  return (
    <section className={`lane chunk ${color}`}>
      <div className="lane-head">
        <Avatar seed={player?.id ?? "ai"} avatar={player?.avatar} me={isMe} size={44} />
        <div className="ellipsis">
          <div className="lane-name ellipsis">{isMe ? `Sen · ${player?.name ?? ""}` : player?.name ?? "AI"}</div>
          <div className="lane-role">{role}</div>
        </div>
        <div className="lane-score">{scoreValue ?? player?.score ?? 0}</div>
      </div>

      <div className="pad">
        <div className="pad-holes">
          {Array.from({ length: holes }, (_, i) => (
            <span key={i} />
          ))}
        </div>
        <div className="pad-art">
          <PadArt board={board} browsable={browsable} loaderLabel={board.genStatus} />
        </div>
        {flashKey > 0 && (
          <span className="pad-flash" key={flashKey}>
            Yeni parça!
          </span>
        )}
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

      {/* No letter tiles: the word's length is not given away. The word shows once it is known. */}
      <div className="tiles">{shownWord ? <span className="tile-word">{shownWord.toLocaleUpperCase("tr")}</span> : null}</div>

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
        {board.guesses.slice(-6).map((g, i) => (
          <GuessChip key={`${board.guesses.length - 6 + i}-${g.text}`} guess={g} />
        ))}
      </div>
    </section>
  );
}
