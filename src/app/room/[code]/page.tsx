"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import type { PlayerPublic, RoomState, RoundPhase, WordProblem } from "@/shared/types";
import { clearPlayerId, getSocket, loadAvatar, loadName, loadPlayerId, saveAvatar, saveName, savePlayerId } from "@/lib/socket";
import { isAvatarId, randomAvatar } from "@/components/Avatar";
import { AvatarPicker } from "@/components/AvatarPicker";
import { QrCode } from "@/components/QrCode";
import { Lane } from "@/components/Lane";
import { Avatar } from "@/components/Avatar";
import { StepTimer } from "@/components/StepTimer";
import { isMuted, setMuted, sfx, unlockAudio } from "@/lib/sound";
import { IconClock, IconCrown, IconDouble, IconMute, IconSound } from "@/components/Icons";
import { SettingsPanel } from "@/components/SettingsPanel";
import type { JokerType } from "@/shared/types";
import { JokerCard } from "@/components/JokerCard";
import { MobilePick, MobileRoom } from "@/components/mobile/MobileRoom";
import { heatText } from "@/components/GuessChip";
import { Interstitials } from "@/components/match/Interstitials";
import { MatchPick } from "@/components/match/MatchPick";
import { Scoreboard } from "@/components/match/Scoreboard";
import { useIsMobile } from "@/lib/useMobile";
import { EduLobby } from "@/components/edu/EduLobby";
import { categoryById } from "@/shared/curriculum";

const PHASE_LABELS: Record<RoundPhase, string> = {
  lobby: "Lobi",
  picking: "Kelime seçimi",
  generating: "Çiziliyor",
  revealing: "Tahmin zamanı",
  finished: "Tur bitti",
};

export default function RoomPage() {
  const { code: rawCode } = useParams<{ code: string }>();
  const code = rawCode.toUpperCase();
  const socket = useMemo(() => getSocket(), []);
  const router = useRouter();

  const [state, setState] = useState<RoomState | null>(null);
  const [playerId, setPlayerId] = useState<string | undefined>();
  const [name, setName] = useState("");
  const [needsName, setNeedsName] = useState(false);
  const [avatar, setAvatar] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [customWord, setCustomWord] = useState("");
  const [copied, setCopied] = useState(false);
  const inviteRef = useRef<HTMLInputElement>(null);
  const [myWord, setMyWord] = useState<string | null>(null);
  const [loadingWords, setLoadingWords] = useState(false);
  const [guess, setGuess] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  /** Shown next to the word field: my word could not be drawn (rejected or swapped). */
  const [wordNotice, setWordNotice] = useState<string | null>(null);
  const guessInput = useRef<HTMLInputElement>(null);
  const isMobile = useIsMobile();

  // Remember my secret word in this tab so a refresh still shows it on my tiles.
  const wordKey = `word:${code}`;
  useEffect(() => setMyWord(sessionStorage.getItem(wordKey)), [wordKey]);
  useEffect(() => {
    if (myWord) sessionStorage.setItem(wordKey, myWord);
    else sessionStorage.removeItem(wordKey);
  }, [myWord, wordKey]);

  // Join (or re-join) the room.
  const join = (n: string) => {
    socket.emit("room:join", { code, name: n, playerId: loadPlayerId(code), avatar: loadAvatar() || undefined }, (r) => {
      if (!r.ok) return setError(r.error);
      savePlayerId(code, r.playerId);
      setPlayerId(r.playerId);
      setNeedsName(false);
    });
  };

  useEffect(() => {
    const onState = (s: RoomState) => setState(s);
    const onError = (m: string) => setError(m);
    // My word can't be drawn: either pick another one (lobby) or it was swapped (round already running).
    const onRejected = ({ word, reason }: { word: string; reason: WordProblem }) => {
      setMyWord(null);
      setCustomWord("");
      setWordNotice(
        reason === "unsuitable"
          ? `“${word}” bu oyun için uygun değil. Başka bir kelime seç.`
          : reason === "service"
            ? "Çizim servisine şu an ulaşılamıyor. Biraz sonra kelimeni tekrar seç."
            : `“${word}” çizilemedi. Başka bir kelime seç.`,
      );
    };
    const onReplaced = ({ word, reason }: { word: string; reason: WordProblem }) => {
      setMyWord(word);
      setWordNotice(reason === "unsuitable" ? `Kelimen uygun olmadığı için “${word}” ile değiştirildi.` : `Kelimen çizilemediği için “${word}” ile değiştirildi.`);
    };
    socket.on("room:state", onState);
    socket.on("room:error", onError);
    socket.on("round:wordRejected", onRejected);
    socket.on("round:wordReplaced", onReplaced);
    // Already seated in this tab (e.g. refresh) -> rejoin silently.
    // New tab -> ask for a name (prefilled), so two tabs = two players.
    if (loadPlayerId(code)) join(loadName());
    else {
      setName(loadName());
      const stored = loadAvatar();
      const saved = isAvatarId(stored) ? stored : randomAvatar();
      saveAvatar(saved);
      setAvatar(saved);
      setNeedsName(true);
    }
    // Re-join after reconnects (e.g. phone screen lock).
    const onConnect = () => loadPlayerId(code) && join(loadName());
    socket.on("connect", onConnect);
    fetch("/api/info")
      .then((r) => r.json())
      .then((d) => setBaseUrl(d.publicBaseUrl ?? window.location.origin))
      .catch(() => setBaseUrl(window.location.origin));
    return () => {
      socket.off("room:state", onState);
      socket.off("room:error", onError);
      socket.off("round:wordRejected", onRejected);
      socket.off("round:wordReplaced", onReplaced);
      socket.off("connect", onConnect);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // Switching between a single round and a BO3 / BO5 series clears the picked words on the server.
  const roomMode = state?.mode;
  const prevMode = useRef(roomMode);
  useEffect(() => {
    // Only on a real switch, not on first load (a refresh keeps the word you picked).
    if (prevMode.current && roomMode && prevMode.current !== roomMode) {
      setMyWord(null);
      setSuggestions([]);
      setCustomWord("");
    }
    prevMode.current = roomMode;
  }, [roomMode]);

  // Reset local pick state when a finished round goes back to the lobby
  // (not on first load, so a refresh keeps the word you picked).
  const phase = state?.phase;
  const prevPhase = useRef(phase);
  useEffect(() => {
    if (phase === "lobby" && prevPhase.current && prevPhase.current !== "lobby" && prevPhase.current !== "picking") {
      setSuggestions([]);
      setCustomWord("");
      setMyWord(null);
      setFeedback(null);
      setWordNotice(null);
    }
    // An error message belongs to the moment it happened; it does not follow into the next phase.
    if (prevPhase.current && prevPhase.current !== phase) setError(null);
    prevPhase.current = phase;
    // Put the cursor in the guess box as soon as guessing opens.
    if (phase === "revealing") guessInput.current?.focus();
  }, [phase]);

  // Sound: unlock on first interaction (browser autoplay rules), then cue events.
  const [muted, setMutedState] = useState(false);
  useEffect(() => {
    setMutedState(isMuted());
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);
  const soundPhase = useRef(phase);
  useEffect(() => {
    if (phase === "revealing" && soundPhase.current !== "revealing") sfx.start();
    if (phase === "finished" && soundPhase.current === "revealing") {
      if (state?.winnerIds.includes(playerId ?? "")) sfx.win();
      else if (state?.winnerIds.length) sfx.lose();
    }
    soundPhase.current = phase;
  }, [phase, state?.winnerIds, playerId]);

  // A new drawing step renews the guess, so clear the old feedback and refocus.
  const targetStep = state?.boards.find((b) => !!playerId && b.guesserIds.includes(playerId))?.revealedCount;
  useEffect(() => {
    setFeedback(null);
    guessInput.current?.focus();
    if (targetStep && targetStep > 1) sfx.newPart();
  }, [targetStep]);

  if (needsName) {
    const submitName = () => {
      if (!name.trim()) return;
      saveName(name);
      join(name);
    };
    return (
      <main className="page">
        <div className="logo">Çizbil</div>
        <div className="chunk card peach" style={{ width: "min(440px, 100%)" }}>
          <h2>Oda {code}</h2>
          <p>Katılmak için ismini yaz, avatarını seç.</p>
          {avatar && (
            <AvatarPicker
              value={avatar}
              onChange={(a) => {
                saveAvatar(a);
                setAvatar(a);
              }}
            />
          )}
          <div className="row">
            <input
              className="input grow"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submitName()}
              placeholder="İsmin"
              maxLength={24}
            />
            <button className="btn" onClick={submitName}>
              Katıl
            </button>
          </div>
          {error && <p className="error-text">{error}</p>}
        </div>
      </main>
    );
  }

  if (!state)
    return (
      <main className="page">
        <div className="logo">Çizbil</div>
        <p className="disp">{error ?? "Bağlanıyor…"}</p>
      </main>
    );

  const me = state.players.find((p) => p.id === playerId);
  const isHost = state.hostId === playerId;
  const joinUrl = `${baseUrl}/room/${state.code}`;
  const canStart =
    state.mode === "duel"
      ? state.players.length === 2 && state.players.every((p) => p.hasPickedWord)
      : state.mode === "match"
        ? state.players.length === 2
        : state.mode === "edu"
          ? !!state.edu?.categoryId
          : true;
  const match = state.match;
  const inRound = state.phase === "generating" || state.phase === "revealing" || state.phase === "finished";
  const waitingForOpponent = state.mode !== "party" && state.mode !== "edu" && state.players.length < 2;
  const eduMenu = () => socket.emit("edu:config", { grade: state.edu?.grade ?? 3, categoryId: null });
  const eduTopic = categoryById(state.edu?.categoryId)?.title;
  const hostName = state.players.find((p) => p.id === state.hostId)?.name ?? "Oda sahibi";
  const opponent = state.players.find((p) => p.id !== playerId);

  // Leave the room for good and go back to the home page (to create or join another room).
  const leave = () => {
    if (inRound && state.phase !== "finished" && !window.confirm("Oyun devam ediyor. Odadan çıkmak istediğine emin misin?")) return;
    const done = () => {
      clearPlayerId(code);
      sessionStorage.removeItem(wordKey);
      router.push("/");
    };
    const fallback = setTimeout(done, 1500); // leave anyway if the server does not answer
    socket.emit("room:leave", () => {
      clearTimeout(fallback);
      done();
    });
  };

  const suggest = () => {
    setLoadingWords(true);
    socket.emit("round:suggestWords", (r) => {
      setSuggestions(r.words);
      setLoadingWords(false);
    });
  };
  const pick = (word: string) => {
    const w = word.trim();
    if (!w) return;
    setMyWord(w);
    setWordNotice(null);
    socket.emit("round:pickWord", { word: w });
  };

  // The board I guess goes left (peach), the board drawn from my word goes right (mint).
  const myTarget = state.boards.find((b) => !!playerId && b.guesserIds.includes(playerId));
  const myOwn = state.boards.find((b) => b.ownerId === playerId);
  const roundOpen = state.phase === "revealing" && !!myTarget && !myTarget.solvedBy;
  const guessesLeft = me?.guessesLeft ?? 0;
  const guessesMax = me?.guessesMax ?? 1;
  const canGuess = roundOpen && guessesLeft > 0;
  const jokers = me?.jokers;
  const iWon = state.winnerIds.includes(playerId ?? "");

  const submitGuess = () => {
    const g = guess.trim();
    if (!g || !myTarget) return;
    setGuess("");
    socket.emit("round:guess", { boardId: myTarget.id, guess: g }, (r) => {
      if (!r.correct && !r.rejected) sfx.wrong();
      setFeedback(
        r.correct
          ? "Bildin!"
          : r.rejected === "noGuessesLeft"
            ? "Bu adımda hakkın bitti, yeni çizimi bekle"
            : r.rejected
              ? "Şu an tahmin yapılamıyor"
              : r.guessesLeft
                ? `“${g}” değil, bir hakkın daha var`
                : `“${g}” değil. Yeni parça gelince tekrar dene`,
      );
    });
  };
  const playJoker = (joker: JokerType) => {
    if (!myTarget) return;
    socket.emit("round:joker", { boardId: myTarget.id, joker });
    sfx.joker();
    if (joker === "doubleGuess") {
      setFeedback("Çift tahmin: bu adımda bir hakkın daha var");
      setTimeout(() => guessInput.current?.focus(), 100);
    }
  };

  const resultText =
    state.phase !== "finished"
      ? null
      : iWon
        ? state.mode === "edu"
          ? "Bildin!"
          : "Kazandın!"
        : state.winnerIds.length
          ? `Kazanan: ${state.players.find((p) => p.id === state.winnerIds[0])?.name ?? ""}`
          : state.mode === "edu"
            ? `Cevap: ${state.boards[0]?.word ?? ""}`
            : "Kimse bilemedi";

  // Hot/cold: once my latest wrong guess has been rated, say so next to the "not it" message.
  const myLastGuess = myTarget?.guesses.filter((g) => g.playerId === playerId).at(-1);
  const heat = heatText(myLastGuess);
  const feedbackText = feedback && heat && myLastGuess && feedback.startsWith(`“${myLastGuess.text}”`) ? `“${myLastGuess.text}” değil · ${heat}` : feedback;

  const overlays = (
    <Interstitials state={state} playerId={playerId} isHost={isHost} onNext={() => socket.emit("round:next")} onLeave={leave} onMenu={eduMenu} />
  );

  // Eğitim modu (tek cihaz): its own topic picker instead of the QR / players lobby.
  if (state.mode === "edu" && !inRound)
    return (
      <EduLobby
        state={state}
        compact={isMobile}
        onConfig={(grade, categoryId) => socket.emit("edu:config", { grade, categoryId })}
        onStart={() => socket.emit("round:start")}
        onSettings={(patch) => socket.emit("room:settings", patch)}
        onLeave={leave}
      />
    );
  const scoreValue = (pl: PlayerPublic) => (match ? (match.wins[pl.id] ?? 0) : pl.score);

  // Match mode: tur intro and word pick have their own screen (desktop and phone).
  if (match && (match.phase === "turIntro" || match.phase === "wordPick")) {
    const matchPick = (
      <MatchPick
        {...{ state, playerId, myWord, suggestions, loadingWords, customWord, setCustomWord, suggest }}
        notice={wordNotice}
        autoFocus={!isMobile}
        pick={(w) => {
          pick(w);
          setCustomWord("");
        }}
      />
    );
    // Phones: a screen that follows the visible area, so the word field stays above the keyboard.
    if (isMobile)
      return (
        <>
          <MobilePick>
            <header className="m-top">
              <button className="btn white sm m-leave" onClick={leave}>
                Çık
              </button>
              <span className="pill m-pill tur">Tur {match.turNo}</span>
              <span className="m-logo" />
              <Scoreboard players={state.players} meId={playerId} value={scoreValue} compact />
            </header>
            {matchPick}
          </MobilePick>
          {overlays}
        </>
      );
    return (
      <>
        <div className="screen">
          <header className="topbar">
            <div className="row">
              <span className="logo-sm">Çizbil</span>
              <span className="pill tur">Tur {match.turNo}</span>
            </div>
            <div className="row" />
            <div className="row right">
              <Scoreboard players={state.players} meId={playerId} value={scoreValue} />
              <button className="btn white sm" onClick={leave}>
                Odadan çık
              </button>
            </div>
          </header>
          {matchPick}
          <div />
        </div>
        {overlays}
      </>
    );
  }

  if (isMobile)
    return (
      <>
      <MobileRoom
        {...{ state, playerId, me, opponent, isHost, hostName, joinUrl, baseUrl, canStart, waitingForOpponent, error, muted }}
        {...{ myWord, suggestions, loadingWords, customWord, setCustomWord, suggest, pick, wordNotice }}
        {...{ myTarget, myOwn, roundOpen, canGuess, guessesLeft, guessesMax, iWon, resultText, guess, setGuess, submitGuess, playJoker }}
        feedback={feedbackText}
        toggleMute={() => {
          setMuted(!muted);
          setMutedState(!muted);
        }}
        onStart={() => socket.emit("round:start")}
        onNextRound={() => socket.emit("round:next")}
        onLeave={leave}
        onMenu={eduMenu}
        lobbyExtra={
          <SettingsPanel mode={state.mode} settings={state.settings} editable={isHost} onChange={(patch) => socket.emit("room:settings", patch)} />
        }
      />
      {overlays}
      </>
    );

  const topbar = (
    <header className="topbar">
      <div className="row">
        <span className="logo-sm">Çizbil</span>
        <span className="pill tur">Tur {match ? match.turNo : Math.max(1, state.round)}</span>
        {inRound && myTarget ? (
          <span className="pill level">Adım {Math.max(1, myTarget.revealedCount)}</span>
        ) : (
          <span className="pill">{state.mode === "duel" ? "Düello" : state.mode === "match" ? `Düello · ${state.settings.winsNeeded * 2 - 1} turluk maç` : state.mode === "edu" ? "Eğitim" : "Parti"}</span>
        )}
        {(inRound || match) && <Scoreboard players={state.players} meId={playerId} value={scoreValue} />}
      </div>
      <div className="row">
        {state.phase === "revealing" && (
          <StepTimer
            until={state.nextRevealAt}
            label={
              state.boards.length && state.boards.every((b) => b.revealedCount >= b.totalStages)
                ? "Son tahmin süresi"
                : `Sonraki parça · Adım ${myTarget?.revealedCount ?? 1}/${myTarget?.totalStages ?? 5}`
            }
          />
        )}
        {state.phase !== "revealing" &&
          (resultText && !match ? (
            <span className="pill" style={{ background: "var(--butter)" }}>{resultText}</span>
          ) : (
            <span className="pill">{PHASE_LABELS[state.phase]}</span>
          ))}
      </div>
      <div className="row right">
        {state.mode === "edu" && eduTopic && <span className="pill">{eduTopic}</span>}
        {state.phase === "finished" && !match &&
          (isHost ? (
            <button className="btn sm" onClick={() => socket.emit("round:next")}>
              {state.mode === "edu" ? "Sonraki kelime" : "Yeni tur"}
            </button>
          ) : (
            <span className="pill">{hostName} yeni turu başlatacak</span>
          ))}
        {!inRound && <span className="pill">Oda {state.code}</span>}
        <button className="btn white sm" onClick={leave} title="Odadan çık ve ana sayfaya dön">
          Odadan çık
        </button>
        <button
          className="btn white sm icon-btn"
          aria-label={muted ? "Sesi aç" : "Sesi kapat"}
          title={muted ? "Sesi aç" : "Sesi kapat"}
          onClick={() => {
            setMuted(!muted);
            setMutedState(!muted);
          }}
        >
          {muted ? <IconMute /> : <IconSound />}
        </button>
      </div>
    </header>
  );

  if (!inRound) {
    return (
      <>
      {overlays}
      <div className="screen">
        {topbar}
        <section className="lobby">
          <div className="chunk card butter">
            <h3>Telefonunla okut, katıl</h3>
            <div className="qr">{baseUrl && <QrCode text={joinUrl} size={480} />}</div>
            <div className="code-tiles">
              {[...state.code].map((c, i) => (
                <span key={i} className="tile">
                  {c}
                </span>
              ))}
            </div>
            <div className="invite">
              <span className="invite-label">Davet bağlantısı</span>
              <div className="row">
                <input ref={inviteRef} className="input grow" readOnly value={joinUrl} onFocus={(e) => e.target.select()} aria-label="Davet bağlantısı" />
                <button
                  className="btn white sm"
                  onClick={async () => {
                    // The test server is plain http on the LAN, where navigator.clipboard is missing; fall back to execCommand.
                    try {
                      await navigator.clipboard.writeText(joinUrl);
                    } catch {
                      inviteRef.current?.select();
                      document.execCommand("copy");
                    }
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? "Kopyalandı" : "Kopyala"}
                </button>
              </div>
            </div>
          </div>

          {state.mode === "duel" ? (
            <div className="chunk card peach">
              <h3>Kelimeni seç</h3>
              <p>Rakibine bir kelime seç. AI bu kelimeyi senin yerine çizecek, rakibin de çizimden ne olduğunu bulmaya çalışacak. Aynı anda sen de onun kelimesini tahmin edeceksin.</p>
              <button className="btn white" onClick={suggest} disabled={loadingWords}>
                {loadingWords ? "Öneriliyor…" : suggestions.length ? "Başka öner" : "Kelime öner"}
              </button>
              <div className="row wrap">
                {suggestions.map((w) => (
                  <button key={w} className={myWord === w ? "btn sm" : "btn sm white"} onClick={() => pick(w)}>
                    {w}
                  </button>
                ))}
              </div>
              <div className="row">
                <input
                  className="input grow"
                  value={customWord}
                  onChange={(e) => setCustomWord(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && pick(customWord)}
                  placeholder="ya da kendin yaz"
                  maxLength={40}
                />
                <button className="btn white" onClick={() => pick(customWord)}>
                  Seç
                </button>
              </div>
              {wordNotice && <p className="error-text">{wordNotice}</p>}
              {me?.hasPickedWord && myWord && (
                <p className="disp">
                  Kelimen: {myWord} <span className="muted">(değiştirebilirsin)</span>
                </p>
              )}
              <div className="rules">
                <strong className="disp">Nasıl oynanır?</strong>
                <span>
                  Çizim {state.settings.stages} parçada yavaş yavaş ortaya çıkar. Her yeni parçada {state.settings.guessesPerStep} tahmin hakkın var.
                </span>
                <span>Ne kadar erken bilirsen o kadar çok puan alırsın: 400, 300, 200, 100.</span>
                {state.settings.jokers && <span>Takılırsan jokerlerin var, her birini turda bir kez kullanabilirsin.</span>}
              </div>
            </div>
          ) : state.mode === "match" ? (
            <div className="chunk card peach">
              <h3>Düello · {state.settings.winsNeeded * 2 - 1} turluk maç</h3>
              <p>
                Her turun başında ikiniz de {state.settings.pickSeconds} saniye içinde karşı tarafa bir kelime seçersiniz. AI
                iki kelimeyi de parça parça çizer, siz de rakibinizin kelimesini ondan önce bulmaya çalışırsınız.
              </p>
              <div className="rules">
                <strong className="disp">Nasıl kazanılır?</strong>
                <span>Rakibinin kelimesini ilk bilen turu alır.</span>
                <span>{state.settings.winsNeeded} turu ilk kazanan maçı kazanır.</span>
                <span>Kimse bilemezse tur berabere biter.</span>
              </div>
            </div>
          ) : (
            <div className="chunk card peach">
              <h3>Parti modu</h3>
              <p>Bu modda kelimeyi AI seçer ve çizmeye başlar. Herkes aynı çizime bakar, ne olduğunu ne kadar erken bilirsen o kadar çok puan alırsın.</p>
            </div>
          )}

          <div className="chunk card mint">
            <div className="lobby-players">
            <h3>Oyuncular</h3>
            {state.players.map((p) => (
              <div key={p.id} className="player-row">
                <Avatar seed={p.id} avatar={p.avatar} me={p.id === playerId} size={36} />
                <span className="ellipsis">
                  {p.name}
                  {p.id === playerId && " (sen)"}
                </span>
                {p.id === state.hostId && <IconCrown />}
                <span className="state">
                  {state.mode === "duel" ? (p.hasPickedWord ? "Hazır" : "Seçiyor…") : state.mode === "match" ? "Hazır" : `${p.score} puan`}
                </span>
                <span className={p.connected ? "dot" : "dot off"} />
              </div>
            ))}
            </div>
            <hr className="lobby-split" />
            <SettingsPanel
              mode={state.mode}
              settings={state.settings}
              editable={isHost}
              onChange={(patch) => socket.emit("room:settings", patch)}
            />
            <div style={{ marginTop: "auto" }}>
              {isHost ? (
                <button className="btn" style={{ width: "100%" }} disabled={!canStart} onClick={() => socket.emit("round:start")}>
                  {state.mode === "match" ? "Maçı başlat" : "Turu başlat"}
                </button>
              ) : (
                <p className="disp">{hostName} {state.mode === "match" ? "maçı" : "turu"} başlatacak.</p>
              )}
              <p className="muted" style={{ marginTop: 8, fontSize: 13 }}>
                {waitingForOpponent
                  ? `${state.log.at(-1) ? `${state.log.at(-1)} ` : ""}Rakip bekleniyor: QR kodu okutun ya da linki ikinci bir sekmede açın.`
                  : !canStart
                    ? "İki oyuncu da kelimesini seçince başlayabilirsiniz."
                    : (error ?? state.log.at(-1) ?? "")}
              </p>
            </div>
          </div>
        </section>
        <div />
      </div>
      </>
    );
  }

  const lastLog = error ?? wordNotice ?? state.log.at(-1) ?? null;

  return (
    <>
    {overlays}
    <div className="screen">
      {topbar}

      <section
        className="lanes"
        style={{ gridTemplateColumns: myTarget && myOwn ? "1fr 1fr" : "1fr" }}
      >
        {myTarget && (
          <Lane
            board={myTarget}
            color="peach"
            player={me}
            isMe
            role={
              state.mode === "edu"
                ? `${eduTopic ?? "Eğitim"} konusundan bir kelime`
                : myTarget.ownerId === "ai"
                  ? "AI'ın kelimesini tahmin ediyorsun"
                  : "Rakibinin kelimesini tahmin ediyorsun"
            }
            guessesLabel="Tahminlerin"
            showJokerResults
            browsable
            scoreValue={match ? scoreValue(me!) : undefined}
            winText={state.phase === "finished" && iWon ? "Bildin!" : null}
          />
        )}
        {myTarget && myOwn && <div className="vs">VS</div>}
        {myOwn && (
          <Lane
            board={myOwn}
            color="mint"
            player={opponent}
            isMe={false}
            role="Senin kelimeni tahmin ediyor"
            knownWord={myWord}
            guessesLabel={`${opponent?.name ?? "Rakip"} tahminleri`}
            scoreValue={match && opponent ? scoreValue(opponent) : undefined}
            winText={state.phase === "finished" && opponent && state.winnerIds.includes(opponent.id) ? "Bildi!" : null}
          />
        )}
      </section>

      <footer className="controls chunk">
          <div className="controls-row">
            <input
              className="input grow"
              value={guess}
              onChange={(e) => setGuess(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submitGuess()}
              placeholder={
                canGuess
                  ? "Tahminini yaz…"
                  : roundOpen
                    ? "Hakkın bitti, yeni çizimi bekle…"
                    : state.phase === "generating"
                      ? "Çizim hazırlanıyor…"
                      : "Tur bitti"
              }
              disabled={!canGuess}
              ref={guessInput}
              maxLength={64}
            />
            <button className="btn mint" onClick={submitGuess} disabled={!canGuess}>
              Gönder
            </button>
            <JokerCard
              kind="doubleGuess"
              color="sky"
              icon={<IconDouble />}
              title="Çift tahmin"
              desc="Bu adımda +1 hak"
              status={jokers?.doubleGuess}
              disabled={!roundOpen}
              onUse={() => playJoker("doubleGuess")}
            />
            <JokerCard
              kind="extraTime"
              icon={<IconClock />}
              title="+5 saniye"
              desc="Sonraki parça gecikir"
              status={jokers?.extraTime}
              disabled={!roundOpen}
              onUse={() => playJoker("extraTime")}
            />
            <JokerCard
              kind="audioHint"
              icon={<IconSound />}
              title="Sesli ipucu"
              desc="AI ipucu söyler"
              status={jokers?.audioHint}
              disabled={!roundOpen}
              onUse={() => playJoker("audioHint")}
            />
          </div>
          <div className="guess-rule">
            <span className="rule-pips" aria-label={`${guessesLeft} tahmin hakkı`}>
              {Array.from({ length: guessesMax }, (_, i) => (
                <span key={i} className={i < guessesLeft ? "gpip on" : "gpip"} />
              ))}
            </span>
            <span className="ellipsis">
              {feedbackText && state.phase !== "lobby"
                ? feedbackText
                : roundOpen
                  ? guessesLeft > 0
                    ? `Bu çizim adımında ${guessesLeft} tahmin hakkın var. Yeni parça gelince hakkın yenilenir.`
                    : "Bu adımdaki hakkını kullandın. Yeni parça gelince tekrar tahmin edebilirsin."
                  : (lastLog ?? "")}
            </span>
          </div>
      </footer>
    </div>
    </>
  );
}
