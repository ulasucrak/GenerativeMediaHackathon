"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import type { BoardPublic, PlayerPublic } from "@/shared/types";
import { Avatar } from "@/components/Avatar";
import { GuessChip } from "@/components/GuessChip";
import { PadArt } from "@/components/PadArt";
import { StepTimer } from "@/components/StepTimer";
import { JokerCard } from "@/components/JokerCard";
import { IconClock, IconDouble, IconSound } from "@/components/Icons";
import type { MobileRoomProps } from "./MobileRoom";
import { MuteButton } from "./MobileTop";
import { EduInfo } from "@/components/edu/EduInfo";
import { categoryById } from "@/shared/curriculum";

type Focus = "target" | "own";

/** Phone round screen: one big drawing, the other as a tappable mini card, guess + jokers below. */
export function MobileRound(p: MobileRoomProps & { keyboard: boolean }) {
  const { state, me, opponent, myTarget, myOwn } = p;
  const finished = state.phase === "finished";
  const [focus, setFocus] = useState<Focus>("target");
  const input = useRef<HTMLInputElement>(null);
  const audio = useRef<HTMLAudioElement>(null);

  // A new round always opens on the drawing you guess.
  useEffect(() => setFocus("target"), [state.round]);

  const big = focus === "own" && myOwn ? myOwn : (myTarget ?? myOwn);
  const small = big === myTarget ? myOwn : myTarget;
  const allDone = state.boards.length > 0 && state.boards.every((b) => b.revealedCount >= b.totalStages);
  const step = myTarget?.revealedCount ?? 1;
  const total = myTarget?.totalStages ?? 5;

  const boardInfo = (b: BoardPublic) => {
    const mine = b === myOwn;
    return {
      color: (mine ? "mint" : "peach") as "mint" | "peach",
      role: mine
        ? finished
          ? `${opponent?.name ?? "Rakip"} ${b.solvedBy ? "kelimeni bildi" : "kelimeni bilemedi"}`
          : `${opponent?.name ?? "Rakip"} senin kelimeni tahmin ediyor`
        : finished
          ? b.solvedBy
            ? "Rakibinin kelimesini bildin"
            : "Rakibinin kelimesi"
        : state.mode === "edu"
          ? `${categoryById(state.edu?.categoryId)?.title ?? "Eğitim"} konusundan bir kelime`
        : b.ownerId === "ai"
          ? "AI'ın kelimesini tahmin ediyorsun"
          : "Rakibinin kelimesini tahmin et",
      knownWord: mine ? p.myWord : null,
      browsable: !mine,
      win: finished
        ? mine
          ? opponent && state.winnerIds.includes(opponent.id)
            ? "Bildi!"
            : null
          : p.iWon
            ? "Bildin!"
            : null
        : null,
    };
  };

  const placeholder = p.canGuess
    ? "Tahminini yaz…"
    : p.roundOpen
      ? "Hakkın bitti, yeni parçayı bekle…"
      : state.phase === "generating"
        ? "Çizim hazırlanıyor…"
        : myTarget?.solvedBy
          ? "Bildin! Rakibi bekle…"
          : "Tur bitti";

  const ruleText =
    p.feedback ??
    (p.roundOpen
      ? p.guessesLeft > 0
        ? `Bu adımda ${p.guessesLeft} hakkın var`
        : "Yeni parça gelince hakkın yenilenir"
      : (p.error ?? state.log.at(-1) ?? ""));

  const standings = [...state.players].sort((a, b) => b.score - a.score);

  return (
    <div className={`m-screen m-round${p.keyboard ? " kb" : ""}`}>
      <header className="m-top m-top-round">
        <ScoreChip player={me} me value={state.match?.wins[me?.id ?? ""]} />
        <div className="m-center">
          {state.phase === "revealing" ? (
            <StepTimer until={state.nextRevealAt} label={allDone ? "Son süre" : `Adım ${step}/${total}`} />
          ) : (
            <span className="pill m-pill">{finished ? `Tur ${Math.max(1, state.round)} bitti` : "Çiziliyor…"}</span>
          )}
        </div>
        {state.mode !== "party" && state.mode !== "edu" ? (
          <ScoreChip player={opponent} value={state.match?.wins[opponent?.id ?? ""]} />
        ) : (
          <span className="pill m-pill">Tur {Math.max(1, state.round)}</span>
        )}
        <MuteButton muted={p.muted} toggle={p.toggleMute} />
      </header>
      {/* Tur / round strip (from tur-demo's top bar) */}
      <div className="m-subbar">
        <button className="m-leave-link" onClick={p.onLeave}>
          Çık
        </button>
        <span className="pill m-pill tur">Tur {state.match?.turNo ?? Math.max(1, state.round)}</span>
        {myTarget && myTarget.revealedCount > 0 && (
          <span className="pill m-pill level">
            Adım {myTarget.revealedCount}/{myTarget.totalStages}
          </span>
        )}
        {state.match && <span className="m-subbar-score">{state.match.winsNeeded * 2 - 1} turluk maç</span>}
      </div>

      <div className="m-stage">
        {big && <BigBoard key={big.id} board={big} {...boardInfo(big)} />}
        {small && !p.keyboard && (
          <MiniBoard board={small} {...boardInfo(small)} onOpen={() => setFocus(small === myOwn ? "own" : "target")} />
        )}
        {!small && state.mode === "party" && !p.keyboard && (
          <div className="m-party-scores">
            {standings.slice(0, 6).map((pl) => (
              <span key={pl.id} className="pill m-pill">
                <Avatar seed={pl.id} avatar={pl.avatar} size={20} me={pl.id === p.playerId} />
                <span className="ellipsis">{pl.name}</span> {pl.score}
              </span>
            ))}
          </div>
        )}
      </div>

      {finished ? (
        <section className="chunk m-result">
          <div className="m-result-title disp">{p.resultText}</div>
          <div className="m-standings">
            {standings.slice(0, 4).map((pl, i) => (
              <div key={pl.id} className="m-stand">
                <span className="m-rank">{i + 1}</span>
                <Avatar seed={pl.id} avatar={pl.avatar} size={26} me={pl.id === p.playerId} />
                <span className="ellipsis">
                  {pl.name}
                  {pl.id === p.playerId && " (sen)"}
                </span>
                <b>{pl.score}</b>
              </div>
            ))}
          </div>
          <EduInfo state={state} />
          {state.mode === "edu" && p.onMenu && (
            <button className="btn white sm m-wide" onClick={p.onMenu}>
              Konu değiştir
            </button>
          )}
          {p.isHost ? (
            <button className="btn m-wide" onClick={p.onNextRound}>
              {state.mode === "edu" ? "Sonraki kelime" : "Yeni tur"}
            </button>
          ) : (
            <p className="m-wait disp">{p.hostName} yeni turu başlatacak</p>
          )}
          <button className="btn white sm m-wide" onClick={p.onLeave}>
            Odadan çık
          </button>
        </section>
      ) : (
        <section className="chunk m-controls">
          {myTarget?.hintText && (
            <div className="hint-bubble m-hint">
              {myTarget.audioUrl && (
                <>
                  <audio ref={audio} src={myTarget.audioUrl} autoPlay />
                  <button className="btn sm" onClick={() => audio.current?.play()}>
                    Dinle
                  </button>
                </>
              )}
              <span>İpucu: {myTarget.hintText}</span>
            </div>
          )}
          <form
            className="m-guess"
            onSubmit={(e) => {
              e.preventDefault();
              // No guess left on this step: keep what was typed for the next one.
              if (p.canGuess) p.submitGuess();
              // keep the keyboard up for the next try
              input.current?.focus();
            }}
          >
            <input
              ref={input}
              className="input grow"
              value={p.guess}
              onChange={(e) => p.setGuess(e.target.value)}
              placeholder={placeholder}
              // Never disabled during a round: a disabled field drops the focus and the
              // phone closes the keyboard in the middle of typing.
              maxLength={64}
              enterKeyHint="send"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
            />
            <button className="btn mint" type="submit" disabled={!p.canGuess || !p.guess.trim()}>
              Gönder
            </button>
          </form>
          <div className="guess-rule m-rule">
            <span className="rule-pips" aria-label={`${p.guessesLeft} tahmin hakkı`}>
              {Array.from({ length: p.guessesMax }, (_, i) => (
                <span key={i} className={i < p.guessesLeft ? "gpip on" : "gpip"} />
              ))}
            </span>
            <span className="ellipsis">{ruleText}</span>
          </div>
          {!p.keyboard && state.settings.jokers && (
            <div className="m-jokers">
              <JokerCard
                kind="doubleGuess"
                color="sky"
                icon={<IconDouble />}
                title="Çift tahmin"
                desc="+1 hak"
                status={me?.jokers.doubleGuess}
                disabled={!p.roundOpen}
                onUse={() => p.playJoker("doubleGuess")}
              />
              <JokerCard
                kind="extraTime"
                icon={<IconClock />}
                title="+5 saniye"
                desc="Parça gecikir"
                status={me?.jokers.extraTime}
                disabled={!p.roundOpen}
                onUse={() => p.playJoker("extraTime")}
              />
              <JokerCard
                kind="audioHint"
                icon={<IconSound />}
                title="Sesli ipucu"
                desc="AI ipucu"
                status={me?.jokers.audioHint}
                disabled={!p.roundOpen}
                onUse={() => p.playJoker("audioHint")}
              />
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function ScoreChip({ player, me = false, value }: { player: PlayerPublic | undefined; me?: boolean; value?: number }) {
  return (
    <div className={`m-score${me ? " me" : ""}`}>
      <Avatar seed={player?.id ?? "ai"} avatar={player?.avatar} size={30} me={me} />
      <span className="m-score-col">
        <span className="m-score-name ellipsis">{me ? "Sen" : (player?.name ?? "Rakip")}</span>
        <b>{value ?? player?.score ?? 0}</b>
      </span>
    </div>
  );
}

interface BoardInfo {
  board: BoardPublic;
  color: "peach" | "mint";
  role: string;
  knownWord: string | null;
  /** Earlier steps can be looked at again (the drawing you guess). */
  browsable: boolean;
  win: string | null;
}

/** Large notebook page with step pips, the word once known and the latest guesses. */
function BigBoard({ board, color, role, knownWord, browsable, win }: BoardInfo) {
  const [flashKey, setFlashKey] = useState(0);
  const seen = useRef(board.revealedCount);
  useEffect(() => {
    if (board.revealedCount > seen.current && board.revealedCount > 1 && !board.word) setFlashKey((k) => k + 1);
    seen.current = board.revealedCount;
  }, [board.revealedCount, board.word]);
  const shownWord = board.word ?? knownWord;
  return (
    <section className={`chunk m-board ${color}`}>
      <div className="m-board-head">
        <span className="m-role ellipsis">{role}</span>
        <span className="m-steps">
          {Array.from({ length: board.totalStages }, (_, i) => (
            <span key={i} className={i < board.revealedCount ? "pip on" : "pip"} />
          ))}
        </span>
      </div>
      <div className="pad m-pad">
        <div className="pad-art">
          <PadArt board={board} browsable={browsable} />
        </div>
        {flashKey > 0 && (
          <span className="pad-flash" key={flashKey}>
            Yeni parça!
          </span>
        )}
        {win && (
          <div className="win-layer">
            <div className="badge-win">{win}</div>
          </div>
        )}
      </div>
      {/* No letter tiles: the word's length is not given away. */}
      {shownWord && (
        <div className="m-tiles">
          <span className="tile-word">{shownWord.toLocaleUpperCase("tr")}</span>
        </div>
      )}
      {board.guesses.length > 0 && (
        <div className="chips m-chips">
          {board.guesses.slice(-4).map((g, i) => (
            <GuessChip key={`${board.guesses.length - 4 + i}-${g.text}`} guess={g} />
          ))}
        </div>
      )}
    </section>
  );
}

/** Compact card for the other drawing; tap to make it the big one. */
function MiniBoard({ board, color, role, knownWord, win, onOpen }: BoardInfo & { onOpen: () => void }) {
  const current = board.stages[board.stages.length - 1];
  const last = board.guesses.slice(-3);
  return (
    <button className={`chunk m-mini ${color}`} onClick={onOpen} aria-label={`${role}: büyüt`}>
      <span className="m-thumb">
        {current?.imageUrl ? <img src={current.imageUrl} alt="" /> : <span className="m-thumb-wait">…</span>}
      </span>
      <span className="m-mini-text">
        <span className="m-mini-role ellipsis">{win ?? role}</span>
        <span className="m-mini-line ellipsis">
          {board.word
            ? `Kelime: ${board.word}`
            : knownWord && color === "mint"
              ? last.length
                ? last.map((g) => g.text).join(" · ")
                : `Kelimen: ${knownWord}`
              : last.length
                ? last.map((g) => g.text).join(" · ")
                : "Henüz tahmin yok"}
        </span>
      </span>
      <span className="m-mini-step">
        {board.revealedCount}/{board.totalStages}
        <small>büyüt</small>
      </span>
    </button>
  );
}
