import QRCode from "qrcode";
import { useEffect, useState, type FormEvent } from "react";
import type { RoomSettings, RoomState } from "../shared/protocol.ts";
import { navigate } from "./App.tsx";
import { Game } from "./Game.tsx";
import { identity, useGame } from "./net.ts";
import { Avatar, Toast } from "./ui.tsx";

export type GameApi = ReturnType<typeof useGame>;

export function RoomPage({ code }: { code: string }) {
  const game = useGame(code);
  const { state, joined, error } = game;

  if (!joined || !state) {
    return <NamePrompt code={code} error={error} onJoin={game.actions.join} waiting={!!identity.playerId(code) && !error} />;
  }
  return (
    <>
      {state.phase === "lobby" ? <Lobby state={state} game={game} /> : <Game state={state} game={game} />}
      <Toast toast={game.toast} />
    </>
  );
}

function NamePrompt({ code, error, onJoin, waiting }: { code: string; error: string | null; onJoin: (n: string) => void; waiting: boolean }) {
  const [name, setName] = useState(identity.name);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) onJoin(name.trim());
  };
  if (waiting) return <div className="center-screen muted">Odaya bağlanılıyor…</div>;
  return (
    <div className="center-screen">
      <form className="card narrow" onSubmit={submit}>
        <p className="muted small">Oda</p>
        <div className="room-code">{code}</div>
        <label className="field">
          <span>Adın</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={16} placeholder="örn. Bora" autoFocus />
        </label>
        <button className="btn primary big" disabled={!name.trim()}>
          Odaya gir
        </button>
        {error && <p className="error">{error}</p>}
        <button type="button" className="btn ghost" onClick={() => navigate("/")}>
          Ana sayfa
        </button>
      </form>
    </div>
  );
}

export function MockWarning() {
  return (
    <div className="mock-warning" role="alert">
      <b>⚠️ Yapay zekâ kapalı (mock mod)</b>
      <span>
        Sunucuda <code>FAL_KEY</code> yok, bu yüzden gerçek çizim yerine yer tutucu görseller gelir. <code>tur-demo/.env</code>{" "}
        dosyasına <code>FAL_KEY=...</code> ekleyip sunucuyu yeniden başlat.
      </span>
    </div>
  );
}

const OPTIONS: { key: keyof RoomSettings; label: string; values: number[]; unit: string }[] = [
  { key: "guessSeconds", label: "Tahmin süresi", values: [5, 10, 15, 20], unit: "sn" },
  { key: "pickSeconds", label: "Kelime seçme süresi", values: [15, 30, 45, 60], unit: "sn" },
  { key: "roundsPerTur", label: "Round sayısı", values: [3, 4, 5], unit: "" },
];

function Lobby({ state, game }: { state: RoomState; game: GameApi }) {
  const me = state.players.find((p) => p.id === game.playerId);
  const isHost = !!me?.isHost;
  const [joinUrl, setJoinUrl] = useState(`${location.origin}/r/${state.code}`);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/info")
      .then((r) => r.json())
      .then((info: { baseUrl: string }) => alive && setJoinUrl(`${info.baseUrl}/r/${state.code}`))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [state.code]);

  useEffect(() => {
    QRCode.toDataURL(joinUrl, { margin: 1, width: 360, color: { dark: "#1d1b26", light: "#ffffff" } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [joinUrl]);

  const connected = state.players.filter((p) => p.connected).length;

  return (
    <div className="lobby">
      <section className="card lobby-join">
        <p className="muted small">Oda kodu</p>
        <div className="room-code">{state.code}</div>
        {qr && <img className="qr" src={qr} alt={`Odaya katılmak için QR: ${joinUrl}`} />}
        <p className="muted small">Telefonunla okut ya da kodu gir</p>
        <button
          className="btn ghost small"
          onClick={() => {
            void navigator.clipboard?.writeText(joinUrl).then(() => game.notify("Link kopyalandı"), () => game.notify(joinUrl));
          }}
        >
          Linki kopyala
        </button>
      </section>

      <section className="card lobby-main">
        <h2>Oyuncular</h2>
        <ul className="player-list">
          {state.players.map((p) => (
            <li key={p.id} className={p.connected ? "" : "offline"}>
              <Avatar player={p} size={44} />
              <span className="pname">
                {p.name}
                {p.id === game.playerId && <em> (sen)</em>}
              </span>
              {!p.connected && <span className="muted small">bağlantı yok</span>}
            </li>
          ))}
          {state.players.length < 2 && <li className="ghost-slot">Rakip bekleniyor…</li>}
        </ul>

        <h2>Oda ayarları</h2>
        <div className="settings">
          <div className="setting">
            <span>Mod</span>
            <div className="chips">
              <button className="chip on" disabled>
                BO3
              </button>
              <button className="chip" disabled title="Yakında">
                BO5
              </button>
              <button className="chip" disabled title="Yakında">
                Puan
              </button>
            </div>
          </div>
          {OPTIONS.map((o) => (
            <div className="setting" key={o.key}>
              <span>{o.label}</span>
              <div className="chips">
                {o.values.map((v) => (
                  <button
                    key={v}
                    className={`chip${state.settings[o.key] === v ? " on" : ""}`}
                    disabled={!isHost}
                    onClick={() => void game.actions.settings({ [o.key]: v })}
                  >
                    {v}
                    {o.unit && ` ${o.unit}`}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        {state.mockAi && <MockWarning />}

        {isHost ? (
          <button className="btn primary big" disabled={connected < 2} onClick={() => void game.actions.start()}>
            {connected < 2 ? "En az 2 oyuncu gerekli" : "Oyunu başlat"}
          </button>
        ) : (
          <p className="muted center">Oda sahibinin oyunu başlatması bekleniyor…</p>
        )}
      </section>
    </div>
  );
}
