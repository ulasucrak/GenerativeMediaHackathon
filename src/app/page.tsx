"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { GameMode } from "@/shared/types";
import { getSocket, loadName, saveName, savePlayerId } from "@/lib/socket";

export default function Home() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setName(loadName()), []);

  const create = (mode: GameMode) => {
    if (!name.trim()) return setError("Önce bir isim gir");
    saveName(name);
    getSocket().emit("room:create", { name, mode }, (r) => {
      if (!r.ok) return setError(r.error);
      savePlayerId(r.code, r.playerId);
      router.push(`/room/${r.code}`);
    });
  };

  const join = () => {
    if (!name.trim() || !code.trim()) return setError("İsim ve oda kodu gerekli");
    saveName(name);
    router.push(`/room/${code.trim().toUpperCase()}`);
  };

  return (
    <>
      <h1>✏️ Çöp Adam Düellosu</h1>
      <div className="card">
        <label className="muted">İsmin</label>
        <div className="row" style={{ marginTop: 8 }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ulaş" maxLength={24} />
        </div>
      </div>
      <div className="grid">
        <div className="card">
          <h3>Oda kur</h3>
          <p className="muted">Ekranında QR kod çıkar, arkadaşın telefonuyla okutup katılır.</p>
          <div className="row">
            <button onClick={() => create("duel")}>Düello (1v1)</button>
            <button className="secondary" onClick={() => create("party")}>Parti (çok oyunculu)</button>
          </div>
        </div>
        <div className="card">
          <h3>Odaya katıl</h3>
          <div className="row">
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCDE" maxLength={5} />
            <button onClick={join}>Katıl</button>
          </div>
        </div>
      </div>
      {error && <p style={{ color: "var(--accent)" }}>{error}</p>}
    </>
  );
}
