"use client";
import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import type { RoomState } from "@/shared/types";
import { getSocket, loadName, loadPlayerId, saveName, savePlayerId } from "@/lib/socket";
import { QrCode } from "@/components/QrCode";
import { Board } from "@/components/Board";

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
    const stored = loadName();
    if (stored || loadPlayerId(code)) join(stored);
    else setNeedsName(true);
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

  if (needsName) {
    return (
      <div className="card">
        <h3>Oda {code}</h3>
        <div className="row">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="İsmin" maxLength={24} />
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

  const suggest = () => socket.emit("round:suggestWords", (r) => setSuggestions(r.words));
  const pick = (word: string) => socket.emit("round:pickWord", { word });

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>Oda {state.code}</h1>
        <span className="badge">
          {state.mode === "duel" ? "Düello" : "Parti"} · Tur {state.round} · {state.phase}
        </span>
      </div>

      <div className="card row" style={{ justifyContent: "space-between" }}>
        {state.players.map((p) => (
          <span key={p.id}>
            {p.connected ? "🟢" : "⚪️"} {p.name} {p.id === state.hostId && "👑"} — {p.score}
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
              <button className="secondary" onClick={suggest}>3 kelime öner</button>
              <div className="row" style={{ marginTop: 8 }}>
                {suggestions.map((w) => (
                  <button key={w} onClick={() => pick(w)}>{w}</button>
                ))}
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <input value={customWord} onChange={(e) => setCustomWord(e.target.value)} placeholder="ya da kendin yaz" />
                <button className="secondary" onClick={() => customWord.trim() && pick(customWord)}>Seç</button>
              </div>
              {me?.hasPickedWord && <p>Kelimen kilitlendi ✅</p>}
            </div>
          )}

          {isHost && (
            <div className="card">
              <button disabled={!canStart} onClick={() => socket.emit("round:start")}>Turu başlat</button>
              {!canStart && <p className="muted">İki oyuncu da kelimesini seçmeli.</p>}
            </div>
          )}
        </div>
      )}

      {inRound && (
        <>
          {state.phase === "generating" && <p className="muted">fal çizimleri hazırlıyor…</p>}
          {state.phase === "finished" && (
            <div className="card">
              <strong>
                {state.winnerIds.length
                  ? `Kazanan: ${state.players.find((p) => p.id === state.winnerIds[0])?.name}`
                  : "Tur bitti"}
              </strong>
              {isHost && (
                <button style={{ marginLeft: 12 }} onClick={() => socket.emit("round:next")}>Yeni tur</button>
              )}
            </div>
          )}
          <div className="grid">
            {state.boards.map((b) => {
              const owner = state.players.find((p) => p.id === b.ownerId);
              const mine = b.ownerId === playerId;
              return (
                <Board
                  key={b.id}
                  board={b}
                  me={me}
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
