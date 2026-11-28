import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { levelName, type JokerKind, type PanelPublic, type PlayerPublic, type RoomState } from "../shared/protocol.ts";
import { navigate } from "./App.tsx";
import { phaseProgress, playHintAudio, useNow, type JokerView } from "./net.ts";
import type { GameApi } from "./Room.tsx";
import { Avatar, PencilLoader, TempChip, TimerBar } from "./ui.tsx";

const ROUND_PHASES = new Set(["roundIntro", "drawing", "guessing"]);

/** Türkçe tamlayan eki: Ayşe → Ayşe'nin, Bora → Bora'nın, Can → Can'ın */
function genitive(name: string): string {
  const vowels = [...name.toLocaleLowerCase("tr")].filter((c) => "aeıioöuü".includes(c));
  const last = vowels[vowels.length - 1] ?? "e";
  const v = ({ a: "ı", ı: "ı", e: "i", i: "i", o: "u", u: "u", ö: "ü", ü: "ü" } as Record<string, string>)[last];
  const endsVowel = "aeıioöuü".includes(name.slice(-1).toLocaleLowerCase("tr"));
  return `${name}'${endsVowel ? "n" : ""}${v}n`;
}

export function Game({ state, game }: { state: RoomState; game: GameApi }) {
  const now = useNow(game.serverNow);
  const progress = phaseProgress(state, now);
  const players = useMemo(() => new Map(state.players.map((p) => [p.id, p])), [state.players]);
  const me = players.get(game.playerId ?? "");
  const opponents = state.panels.filter((p) => p.ownerId !== game.playerId);
  const [target, setTarget] = useState<string | null>(null);
  const targetId = opponents.find((p) => p.ownerId === target)?.ownerId ?? opponents[0]?.ownerId ?? null;
  const inRound = ROUND_PHASES.has(state.phase);

  return (
    <div className={`game phase-${state.phase}`}>
      <TopBar state={state} players={players} progress={progress} meId={game.playerId} />

      <div className="arena">
        <main className="stage">
          {state.phase === "wordPick" ? (
            <WordPick state={state} game={game} progress={progress} players={players} />
          ) : state.panels.length > 0 ? (
            <div className="panels" style={{ "--n": state.panels.length } as CSSProperties}>
              {state.panels.map((panel) => (
                <Panel
                  key={panel.ownerId}
                  panel={panel}
                  state={state}
                  owner={players.get(panel.ownerId)}
                  isMine={panel.ownerId === game.playerId}
                  myWord={game.myWord}
                  isTarget={panel.ownerId === targetId && opponents.length > 1}
                  onSelect={() => panel.ownerId !== game.playerId && setTarget(panel.ownerId)}
                  joker={game.jokers[`${state.turNo}:${panel.ownerId}`]}
                />
              ))}
            </div>
          ) : (
            <div className="stage-empty" />
          )}
        </main>

        <ChatBox state={state} game={game} me={me} players={players} targetId={targetId} inRound={inRound} />
      </div>

      {state.phase === "turIntro" && <TurIntro key={`t${state.turNo}`} state={state} players={state.players} />}
      {state.phase === "roundIntro" && <RoundIntro key={`r${state.turNo}-${state.roundNo}`} state={state} progress={progress} />}
      <Curtain state={state} game={game} players={players} progress={progress} />
    </div>
  );
}

/* --------------------------------- üst bar -------------------------------- */

function TopBar({ state, players, progress, meId }: { state: RoomState; players: Map<string, PlayerPublic>; progress: number; meId?: string }) {
  const showTur = state.phase !== "turIntro";
  const showRound = state.phase === "drawing" || state.phase === "guessing" || state.phase === "turEnd";
  const level = levelName(state.roundNo, state.settings.roundsPerTur);
  const secondsLeft = state.phaseEndsAt ? Math.max(0, Math.ceil((state.phaseEndsAt - state.phaseStartedAt) * (1 - progress) / 1000)) : null;
  const list = [...players.values()];

  return (
    <header className="topbar">
      <div className="topbar-titles">
        <div className={`pill tur-pill${showTur ? " in" : ""}`}>
          Tur {state.turNo}
          {state.phase === "wordPick" && " Başladı"}
        </div>
        <div className={`round-line${showRound ? " in" : ""}`}>
          <span className="pill round-pill">
            Round {state.roundNo}
            {level && <small> · {level}</small>}
          </span>
          {state.phase === "guessing" && <span className="secs">{secondsLeft} sn</span>}
          {state.phase === "drawing" && <span className="secs muted">çiziliyor…</span>}
        </div>
        <div className={`topbar-timer${showRound && state.phase !== "turEnd" ? " in" : ""}`}>
          {state.phase === "guessing" && <TimerBar progress={progress} mode="drain-heat" label="Tahmin süresi" />}
          {state.phase === "drawing" && <TimerBar progress={0} mode="busy" label="Görseller çiziliyor" />}
        </div>
      </div>

      <div className={`scoreboard n${list.length}`} aria-label="Skor">
        {list.length === 2 ? (
          <>
            <ScoreSide p={list[0]} me={list[0].id === meId} />
            <div className="score-nums">
              <b>{list[0].wins}</b>
              <span>–</span>
              <b>{list[1].wins}</b>
            </div>
            <ScoreSide p={list[1]} me={list[1].id === meId} right />
          </>
        ) : (
          list.map((p) => (
            <div key={p.id} className="score-mini">
              <Avatar player={p} size={30} ring={p.id === meId} />
              <b>{p.wins}</b>
            </div>
          ))
        )}
      </div>
    </header>
  );
}

function ScoreSide({ p, me, right }: { p: PlayerPublic; me: boolean; right?: boolean }) {
  return (
    <div className={`score-side${right ? " right" : ""}`}>
      <Avatar player={p} size={34} ring={me} />
      <span className="score-name">{me ? "Sen" : p.name}</span>
    </div>
  );
}

/* ------------------------------ ortadaki yazılar ---------------------------- */

function phaseDuration(state: RoomState): { dur: number; elapsed: number } {
  const dur = state.phaseEndsAt ? state.phaseEndsAt - state.phaseStartedAt : 3000;
  const elapsed = Math.max(0, state.serverNow - state.phaseStartedAt);
  return { dur, elapsed };
}

function TurIntro({ state, players }: { state: RoomState; players: PlayerPublic[] }) {
  const { dur, elapsed } = phaseDuration(state);
  return (
    <div className="intro-overlay" style={{ "--dur": `${dur}ms`, "--delay": `-${elapsed}ms` } as CSSProperties}>
      <div className="intro-title fly">Tur {state.turNo}</div>
      <div className="versus pop">
        {players.map((p, i) => (
          <div className="versus-item" key={p.id}>
            {i > 0 && <span className="vs">VS</span>}
            <div className="versus-player">
              <Avatar player={p} size={72} />
              <span>{p.name}</span>
              <b className="versus-score">{p.wins}</b>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function RoundIntro({ state, progress }: { state: RoomState; progress: number }) {
  const { dur, elapsed } = phaseDuration(state);
  const level = levelName(state.roundNo, state.settings.roundsPerTur);
  return (
    <div className="intro-overlay soft" style={{ "--dur": `${dur}ms`, "--delay": `-${elapsed}ms` } as CSSProperties}>
      <div className="intro-title fly small-fly">
        Round {state.roundNo}
        {level && <small>{level}</small>}
      </div>
      <div className="intro-bar pop">
        <TimerBar progress={progress} mode="fill" label="Hazırlık" />
        <span>Hazırlan…</span>
      </div>
    </div>
  );
}

/* -------------------------------- kelime seçimi ----------------------------- */

const IDEAS = ["sinema", "cyborg", "deniz feneri", "kahve", "astronot", "volkan", "korsan", "piramit", "kaktüs", "ejderha", "itfaiyeci", "lunapark", "denizaltı", "kütüphane", "dinozor", "çadır"];

function WordPick({ state, game, progress, players }: { state: RoomState; game: GameApi; progress: number; players: Map<string, PlayerPublic> }) {
  const [word, setWord] = useState("");
  const locked = !!game.myWord;
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!locked) inputRef.current?.focus();
  }, [locked]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (word.trim()) await game.actions.lock(word);
  };

  const secs = state.phaseEndsAt ? Math.max(0, Math.ceil((state.phaseEndsAt - state.phaseStartedAt) * (1 - progress) / 1000)) : 0;

  return (
    <div className="wordpick">
      <h2 className="wordpick-title">Kelimeni Seç</h2>
      <div className="wordpick-timer">
        <TimerBar progress={progress} mode="drain-red" label="Kelime seçme süresi" />
        <span>{secs} sn</span>
      </div>

      {locked ? (
        <div className="locked-card">
          <span className="lock-icon" aria-hidden="true">
            🔒
          </span>
          <div>
            <p className="muted small">Kelimen kilitlendi, yapay zekâ çizmeye başladı</p>
            <p className="locked-word">{game.myWord?.toLocaleUpperCase("tr")}</p>
          </div>
          <button className="btn ghost small" onClick={() => void game.actions.unlock()}>
            Değiştir
          </button>
        </div>
      ) : (
        <form className="wordpick-form" onSubmit={submit}>
          <input
            ref={inputRef}
            value={word}
            onChange={(e) => setWord(e.target.value)}
            maxLength={24}
            placeholder="örn. sinema"
            aria-label="Kelimen"
            autoComplete="off"
          />
          <button className="btn primary" disabled={!word.trim()}>
            Kilitle 🔒
          </button>
          <button
            type="button"
            className="btn ghost"
            title="Rastgele bir fikir"
            onClick={() => setWord(IDEAS[Math.floor(Math.random() * IDEAS.length)])}
          >
            🎲
          </button>
        </form>
      )}
      <p className="muted small center">Rakibin bunu tahmin etmeye çalışacak. Çizilebilir bir şey seç!</p>

      <ul className="lock-status">
        {[...players.values()].map((p) => {
          const ok = state.lockedPlayerIds.includes(p.id);
          return (
            <li key={p.id} className={ok ? "ok" : ""}>
              <Avatar player={p} size={28} />
              {p.name}
              <span>{ok ? "kilitledi ✓" : "düşünüyor…"}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ---------------------------------- panel ----------------------------------- */

function Panel({
  panel,
  state,
  owner,
  isMine,
  myWord,
  isTarget,
  onSelect,
  joker,
}: {
  panel: PanelPublic;
  state: RoomState;
  owner?: PlayerPublic;
  isMine: boolean;
  myWord: string | null;
  isTarget: boolean;
  onSelect: () => void;
  joker?: JokerView;
}) {
  const [showPeek, setShowPeek] = useState(false);
  const waiting = state.phase === "drawing" || state.phase === "roundIntro";
  const solved = state.lastTur?.solvedOwnerId === panel.ownerId && (state.phase === "turEnd" || state.phase === "matchEnd");
  const zoomUrl = !isMine && state.phase !== "turEnd" && state.phase !== "matchEnd" ? joker?.zoomUrl : undefined;
  const video = !isMine && joker?.videoUrl;
  const word = isMine ? myWord : panel.revealedWord;

  return (
    <section
      className={`panel${isMine ? " mine" : " theirs"}${isTarget ? " target" : ""}${state.phase === "guessing" && !isMine ? " live" : ""}`}
      onClick={onSelect}
      aria-label={isMine ? "Senin kelimen" : `${owner?.name ?? ""} kelimesi`}
    >
      <div className="panel-head">
        {owner && <Avatar player={owner} size={26} />}
        <span>{isMine ? "Senin kelimen" : `${genitive(owner?.name ?? "Rakip")} kelimesi`}</span>
        {!isMine && state.phase === "guessing" && <span className="badge go">Tahmin et!</span>}
        {waiting && panel.stageReady && <span className="badge ready">hazır ✓</span>}
      </div>

      <div className="canvas">
        {panel.imageUrl && (
          <img key={panel.imageUrl} src={panel.imageUrl} alt="" className={`art${waiting ? " dim" : " reveal"}`} draggable={false} />
        )}
        {video && state.phase !== "turEnd" && !waiting && <video className="art" src={video} autoPlay loop muted playsInline />}
        {!panel.imageUrl && !waiting && <div className="paper-blank" />}
        {waiting && (
          <div className="loader-wrap">
            <PencilLoader label={panel.stageReady ? "Hazır, diğerleri bekleniyor" : state.roundNo <= 1 ? "Yapay zekâ çiziyor…" : "Detay ekleniyor…"} />
          </div>
        )}
        {joker?.videoPending && !isMine && <span className="badge corner">🎬 canlanıyor…</span>}
        {joker?.zoomPending && !isMine && <span className="badge corner">🔍 büyüteç hazırlanıyor…</span>}
        {zoomUrl && (
          <button
            className={`peek${showPeek ? " open" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              setShowPeek((v) => !v);
            }}
            title="Büyüteç: sana özel detay"
          >
            <img src={zoomUrl} alt="Büyüteç: sana özel detay" />
            <span>🔍</span>
          </button>
        )}
        {word && (state.phase === "turEnd" || state.phase === "matchEnd" || isMine) && (
          <div className={`word-stamp${solved ? " solved" : ""}${isMine && state.phase !== "turEnd" && state.phase !== "matchEnd" ? " mine" : ""}`}>
            {word.toLocaleUpperCase("tr")}
          </div>
        )}
      </div>
    </section>
  );
}

/* ----------------------------------- chat ----------------------------------- */

const JOKER_UI: Record<JokerKind, { icon: string; label: string; hint: string }> = {
  zoom: { icon: "🔍", label: "Büyüteç", hint: "Yapay zekâ yalnızca sana kelimeyi ele veren bir detayı yakından çizer (~15 sn)" },
  audio: { icon: "🔊", label: "Sesli ipucu", hint: "Yapay zekâ sana sesli bir ipucu fısıldar" },
  animate: { icon: "🎬", label: "Canlandır", hint: "Çizim kısa bir videoya dönüşür (~25 sn)" },
};

function ChatBox({
  state,
  game,
  me,
  players,
  targetId,
  inRound,
}: {
  state: RoomState;
  game: GameApi;
  me?: PlayerPublic;
  players: Map<string, PlayerPublic>;
  targetId: string | null;
  inRound: boolean;
}) {
  const [text, setText] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const canGuess = state.phase === "guessing";
  const hintView = targetId ? game.jokers[`${state.turNo}:${targetId}`] : undefined;
  const hint = hintView?.hintText;
  const hintAudioUrl = hintView?.audioUrl;
  const targetPanel = state.panels.find((p) => p.ownerId === targetId);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [game.chat.length]);
  useEffect(() => {
    if (canGuess && matchMedia("(pointer: fine)").matches) inputRef.current?.focus();
  }, [canGuess]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || !canGuess) return;
    setText("");
    const ok = await game.actions.guess(t);
    if (!ok) setText(t);
  };

  const placeholder: Record<string, string> = {
    guessing: "Tahminini yaz…",
    drawing: "Görseller çiziliyor…",
    roundIntro: "Hazırlan…",
    wordPick: "Önce kelimeni seç",
    turIntro: "Tur başlıyor…",
    turEnd: "Tur bitti",
    matchEnd: "Maç bitti",
  };

  return (
    <aside className="chat">
      <div className="chat-list" ref={listRef} aria-live="polite">
        {game.chat.map((m) => {
          const p = m.playerId ? players.get(m.playerId) : undefined;
          if (m.kind === "system") return <div key={m.id} className="msg system">{m.text}</div>;
          if (m.kind === "correct") return <div key={m.id} className="msg correct">🎉 {m.text}</div>;
          return (
            <div key={m.id} className={`msg guess${m.playerId === game.playerId ? " own" : ""}`}>
              <span className="dot" style={{ background: p?.color }} />
              <b>{p?.name ?? "?"}</b>
              <span className="msg-text">{m.text}</span>
              {m.temperature && <TempChip t={m.temperature} />}
            </div>
          );
        })}
      </div>

      {hint &&
        (hintAudioUrl ? (
          <button type="button" className="hint-banner" onClick={() => void playHintAudio(hintAudioUrl)} title="Tekrar dinle">
            🔊 İpucu: {hint} ↻
          </button>
        ) : (
          <div className="hint-banner">🔊 İpucu: {hint}</div>
        ))}

      <div className="jokers" aria-label="Jokerler">
        {(Object.keys(JOKER_UI) as JokerKind[]).map((k) => {
          const left = me?.jokersLeft.includes(k);
          const disabled =
            !left || !inRound || !targetId || ((k === "animate" || k === "zoom") && !targetPanel?.imageUrl);
          return (
            <button
              key={k}
              className={`joker${left ? "" : " used"}`}
              disabled={disabled}
              title={JOKER_UI[k].hint}
              onClick={() => targetId && void game.actions.joker(k, targetId)}
            >
              <span className="joker-icon">{JOKER_UI[k].icon}</span>
              <span className="joker-label">{JOKER_UI[k].label}</span>
            </button>
          );
        })}
      </div>

      <form className="guess-form" onSubmit={send}>
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder[state.phase] ?? ""}
          disabled={!canGuess}
          maxLength={40}
          aria-label="Tahmin"
          autoComplete="off"
          enterKeyHint="send"
        />
        <button className="btn primary" disabled={!canGuess || !text.trim()}>
          Gönder
        </button>
      </form>
    </aside>
  );
}

/* ------------------------------ perde ve sonuçlar ---------------------------- */

/** "Sen, Bora'nın kelimesini Round 3'te bildin!" / "Bora, senin kelimeni Round 2'de bildi!" */
function turSentence(winner: PlayerPublic, owner: PlayerPublic | undefined, meId: string | undefined, round: number): string {
  const who = winner.id === meId ? "Sen" : winner.name;
  const whose = owner?.id === meId ? "senin kelimeni" : `${genitive(owner?.name ?? "rakibin")} kelimesini`;
  const at = `Round ${round}'${[1, 2, 7, 8].includes(round % 10) ? "de" : round % 10 === 5 ? "te" : round % 10 === 3 || round % 10 === 4 ? "te" : "da"}`;
  return `${who}, ${whose} ${at} bildi${winner.id === meId ? "n" : ""}!`;
}

function Curtain({ state, game, players, progress }: { state: RoomState; game: GameApi; players: Map<string, PlayerPublic>; progress: number }) {
  const closed = state.phase === "turEnd" || state.phase === "matchEnd";
  const list = [...players.values()];
  const me = players.get(game.playerId ?? "");
  const t = state.lastTur;
  const winner = t?.winnerId ? players.get(t.winnerId) : undefined;
  const solvedOwner = t?.solvedOwnerId ? players.get(t.solvedOwnerId) : undefined;
  const matchDecided = list.some((p) => p.wins >= state.settings.winsNeeded) || state.turNo >= state.settings.maxTurs;
  const champ = state.matchWinnerId ? players.get(state.matchWinnerId) : undefined;
  const words = state.panels.map((p) => ({ owner: players.get(p.ownerId), word: p.revealedWord }));

  return (
    <div className={`curtain${closed ? " closed" : ""}`} aria-hidden={!closed}>
      <div className="drape left" />
      <div className="drape right" />
      <div className="valance" />
      {closed && (
        <div className="curtain-card" key={state.phase}>
          {state.phase === "turEnd" ? (
            <>
              <h2 className="curtain-title">Tur {t?.turNo} Bitti</h2>
              <p className="curtain-sub">
                {winner ? turSentence(winner, solvedOwner, me?.id, t?.roundNo ?? 0) : "Kimse bilemedi, tur berabere"}
              </p>
            </>
          ) : (
            <>
              <div className="trophy" aria-hidden="true">
                🏆
              </div>
              <h2 className="curtain-title">{champ ? (champ.id === me?.id ? "Maçı kazandın!" : `Maçı ${champ.name} kazandı!`) : "Maç berabere!"}</h2>
            </>
          )}

          <div className="final-score">
            {list.map((p, i) => (
              <div className="fs-item" key={p.id}>
                {i > 0 && list.length === 2 && <span className="fs-dash">–</span>}
                <div className={`fs-player${p.id === t?.winnerId && state.phase === "turEnd" ? " won" : ""}${p.id === state.matchWinnerId ? " champ" : ""}`}>
                  <Avatar player={p} size={64} ring={p.id === me?.id} />
                  <span>{p.name}</span>
                  <b>{p.wins}</b>
                </div>
              </div>
            ))}
          </div>

          <ul className="revealed">
            {words.map((w, i) => (
              <li key={i}>
                <span>{w.owner?.name}</span>
                <b>{w.word?.toLocaleUpperCase("tr")}</b>
              </li>
            ))}
          </ul>

          {state.phase === "turEnd" ? (
            <div className="next-bar">
              <TimerBar progress={progress} mode="fill" label="Sonraki" />
              <span>{matchDecided ? "Maç sonucu geliyor…" : `Tur ${state.turNo + 1} başlıyor…`}</span>
            </div>
          ) : (
            <div className="curtain-actions">
              {me?.isHost ? (
                <button className="btn primary big" onClick={() => void game.actions.rematch()}>
                  Rövanş 🔁
                </button>
              ) : (
                <p className="muted">Oda sahibi rövanşı başlatabilir</p>
              )}
              <button className="btn ghost" onClick={() => navigate("/")}>
                Ana sayfa
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
