import { useEffect, useState, type FormEvent } from "react";
import { emitAck, identity } from "./net.ts";
import { RoomPage } from "./Room.tsx";

export function navigate(path: string) {
  history.pushState(null, "", path);
  dispatchEvent(new PopStateEvent("popstate"));
}

function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    addEventListener("popstate", on);
    return () => removeEventListener("popstate", on);
  }, []);
  return path;
}

export function App() {
  const path = usePath();
  const m = path.match(/^\/r\/([A-Za-z0-9]{4})\/?$/);
  if (m) return <RoomPage key={m[1].toUpperCase()} code={m[1].toUpperCase()} />;
  return <Home />;
}

function Home() {
  const [name, setName] = useState(identity.name);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("Önce adını yaz");
    setBusy(true);
    setError(null);
    try {
      const res = await emitAck<{ code: string; playerId: string }>((s, ack) => s.emit("room:create", { name: name.trim() }, ack));
      identity.setName(name.trim());
      identity.setPlayerId(res.code, res.playerId);
      navigate(`/r/${res.code}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const join = (e: FormEvent) => {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (c.length !== 4) return setError("Oda kodu 4 karakter");
    if (name.trim()) identity.setName(name.trim());
    navigate(`/r/${c}`);
  };

  return (
    <div className="home">
      <header className="brand">
        <div className="logo" aria-hidden="true">
          <span>✏️</span>
        </div>
        <h1>
          Çiz<span>&amp;</span>Bil
        </h1>
        <p>Yapay zekâ senin kelimeni round round çizer. Rakibinin kelimesini ondan önce bil!</p>
      </header>

      <div className="home-cards">
        <form className="card" onSubmit={create}>
          <h2>Oda kur</h2>
          <label className="field">
            <span>Adın</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={16} placeholder="örn. Ayşe" autoFocus />
          </label>
          <button className="btn primary big" disabled={busy}>
            {busy ? "Kuruluyor…" : "Yeni oda aç"}
          </button>
        </form>

        <form className="card" onSubmit={join}>
          <h2>Odaya katıl</h2>
          <label className="field">
            <span>Oda kodu</span>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={4}
              placeholder="ABCD"
              className="code-input"
              autoCapitalize="characters"
            />
          </label>
          <button className="btn big">Katıl</button>
          <p className="muted small">Ya da oda sahibinin ekranındaki QR kodu telefonunla okut.</p>
        </form>
      </div>
      {error && <p className="error">{error}</p>}

      <ol className="how">
        <li>
          <b>1</b> Herkes gizli bir kelime seçer
        </li>
        <li>
          <b>2</b> Yapay zekâ her round'da biraz daha detay ekler
        </li>
        <li>
          <b>3</b> Rakibinin kelimesini ilk bilen turu alır, 2 turu alan kazanır
        </li>
      </ol>
    </div>
  );
}
