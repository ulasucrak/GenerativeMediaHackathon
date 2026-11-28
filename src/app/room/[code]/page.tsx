"use client";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import type { RoomState, RoundPhase } from "@/shared/types";
import { getSocket, loadName, loadPlayerId, saveName, savePlayerId } from "@/lib/socket";
import { QrCode } from "@/components/QrCode";
import { Board } from "@/components/Board";
import { Countdown } from "@/components/Countdown";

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

  const [state, setState] = useState<RoomState | null>(null);
  const [playerId, setPlayerId] = useState<string | undefined>();
  const [name, setName] = useState("");
  const [needsName, setNeedsName] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [customWord, setCustomWord] = useState("");
  const [myWord, setMyWord] = useState<string | null>(null);
  const [loadingWords, setLoadingWords] = useState(false);

  // Join (or re-join) the room.
  const join = (n: string) => {
    socket.emit("room:join", { code, name: n, playerId: loadPlayerId(code) }, (r) => {
      if (!r.ok) return setError(r.error);
      savePlayerId(code, r.playerId);
      setPlayerId(r.playerId);
      setNeedsName(false);
    });
  };

  useEffect(() => {
    const onState = (s: RoomState) => setState(s);
    const onError = (m: string) => setError(m);
    socket.on("room:state", onState);
    socket.on("room:error", onError);
    // Already seated in this tab (e.g. refresh) -> rejoin silently.
    // New tab -> ask for a name (prefilled), so two tabs = two players.
    if (loadPlayerId(code)) join(loadName());
    else {
      setName(loadName());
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
      socket.off("connect", onConnect);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // Reset local pick state whenever we're back in the lobby for a new round.
  const backInLobby = state?.phase === "lobby";
  useEffect(() => {
    if (backInLobby) {
      setSuggestions([]);
      setCustomWord("");
      setMyWord(null);
    }
  }, [backInLobby, state?.round]);

  if (needsName) {
    return (
      <div className="card">
        <h3>Oda {code}</h3>
        <div className="row">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && name.trim()) {
                saveName(name);
                join(name);
              }
            }}
            placeholder="İsmin"
            maxLength={24}
          />
          <button
            onClick={() => {
              if (!name.trim()) return;
              saveName(name);
              join(name);
            }}
          >
            Katıl
          </button>
        </div>
        {error && <p style={{ color: "var(--accent)" }}>{error}</p>}
      </div>
    );
  }

  if (!state) return <p className="muted">{error ?? "Bağlanıyor…"}</p>;

  const me = state.players.find((p) => p.id === playerId);
  const isHost = state.hostId === playerId;
  const joinUrl = `${baseUrl}/room/${state.code}`;
  const canStart =
    state.mode === "duel" ? state.players.length === 2 && state.players.every((p) => p.hasPickedWord) : true;
  const inRound = state.phase === "generating" || state.phase === "revealing" || state.phase === "finished";

  const waitingForOpponent = state.mode === "duel" && state.players.length < 2;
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
    socket.emit("round:pickWord", { word: w });
  };
  // Boards I have to guess come first.
  const boards = [...state.boards].sort(
    (a, b) => Number(!!playerId && b.guesserIds.includes(playerId)) - Number(!!playerId && a.guesserIds.includes(playerId)),
  );
  const hostName = state.players.find((p) => p.id === state.hostId)?.name ?? "Oda sahibi";

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>Oda {state.code}</h1>
        <span className="badge">
          {state.mode === "duel" ? "Düello" : "Parti"} · Tur {state.round} · {PHASE_LABELS[state.phase]}
        </span>
      </div>

      <div className="card row" style={{ justifyContent: "space-between" }}>
        {state.players.map((p) => (
          <span key={p.id}>
            {p.connected ? "🟢" : "⚪️"} {p.name}
            {p.id === playerId && " (sen)"} {p.id === state.hostId && "👑"} · {p.score} puan
            {state.mode === "duel" && !inRound && (p.hasPickedWord ? " ✅" : " …")}
          </span>
        ))}
      </div>

      {!inRound && (
        <div className="grid">
          <div className="card" style={{ textAlign: "center" }}>
            <p className="muted">Telefonunla okut ve katıl</p>
            {baseUrl && <QrCode text={joinUrl} />}
            <p className="muted" style={{ wordBreak: "break-all" }}>{joinUrl}</p>
          </div>

          {state.mode === "duel" && (
            <div className="card">
              <h3>Kelimeni seç</h3>
              <p className="muted">Rakibin bu kelimenin çizimini tahmin etmeye çalışacak.</p>
              <button className="secondary" onClick={suggest} disabled={loadingWords}>
                {loadingWords ? "Öneriliyor…" : suggestions.length ? "Başka öner" : "3 kelime öner"}
              </button>
              <div className="row" style={{ marginTop: 8 }}>
                {suggestions.map((w) => (
                  <button key={w} className={myWord === w ? "" : "secondary"} onClick={() => pick(w)}>
                    {w}
                  </button>
                ))}
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <input
                  value={customWord}
                  onChange={(e) => setCustomWord(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && pick(customWord)}
                  placeholder="ya da kendin yaz"
                />
                <button className="secondary" onClick={() => pick(customWord)}>Seç</button>
              </div>
              {me?.hasPickedWord && myWord && (
                <p>
                  Kelimen: <strong>{myWord}</strong> ✅ <span className="muted">(değiştirebilirsin)</span>
                </p>
              )}
            </div>
          )}

          <div className="card">
            {isHost ? (
              <button disabled={!canStart} onClick={() => socket.emit("round:start")}>Turu başlat</button>
            ) : (
              <p>{hostName} turu başlatacak.</p>
            )}
            {waitingForOpponent ? (
              <p className="muted">Rakip bekleniyor… QR kodu okutun ya da linki ikinci bir sekmede açın.</p>
            ) : (
              !canStart && <p className="muted">İki oyuncu da kelimesini seçmeli.</p>
            )}
          </div>
        </div>
      )}

      {inRound && (
        <>
          {state.phase === "generating" && <p className="muted">fal ilk çizimleri hazırlıyor, birkaç saniye sürebilir…</p>}
          {state.phase === "revealing" && state.nextRevealAt && (
            <p className="muted">
              {state.boards.every((b) => b.revealedCount >= b.totalStages) ? "Son tahmin hakkı: " : "Sonraki parça: "}
              <Countdown until={state.nextRevealAt} />
            </p>
          )}
          {state.phase === "finished" && (
            <div className="card">
              <strong>
                {state.winnerIds.includes(playerId ?? "")
                  ? "Kazandın! 🎉"
                  : state.winnerIds.length
                    ? `Kazanan: ${state.players.find((p) => p.id === state.winnerIds[0])?.name}`
                    : "Tur bitti, kimse bilemedi"}
              </strong>
              {isHost ? (
                <button style={{ marginLeft: 12 }} onClick={() => socket.emit("round:next")}>Yeni tur</button>
              ) : (
                <span className="muted" style={{ marginLeft: 12 }}>{hostName} yeni turu başlatacak.</span>
              )}
            </div>
          )}
          <div className={state.mode === "duel" ? "duel-grid" : "grid"}>
            {boards.map((b) => {
              const owner = state.players.find((p) => p.id === b.ownerId);
              const mine = b.ownerId === playerId;
              return (
                <Board
                  key={b.id}
                  board={b}
                  me={me}
                  small={state.mode === "duel" && mine}
                  title={b.ownerId === "ai" ? "AI'ın kelimesi" : mine ? "Senin kelimen" : `${owner?.name ?? "Rakip"} kelimesi`}
                  canGuess={state.phase === "revealing" && !!playerId && b.guesserIds.includes(playerId)}
                  onGuess={(guess) =>
                    new Promise((resolve) =>
                      socket.emit("round:guess", { boardId: b.id, guess }, (r) => resolve(r.correct)),
                    )
                  }
                  onJoker={(joker) => socket.emit("round:joker", { boardId: b.id, joker })}
                />
              );
            })}
          </div>
        </>
      )}

      {error && <p style={{ color: "var(--accent)" }}>{error}</p>}
      {state.log.length > 0 && (
        <div className="card muted">
          {state.log.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
      )}
    </>
  );
}
