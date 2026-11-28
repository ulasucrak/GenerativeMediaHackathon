"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { GameMode } from "@/shared/types";
import { getSocket, loadAvatar, loadName, saveAvatar, saveName, savePlayerId } from "@/lib/socket";
import { Avatar, isAvatarId, randomAvatar } from "@/components/Avatar";
import { AvatarPicker } from "@/components/AvatarPicker";

export default function Home() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setName(loadName()), []);
  // First visit: start with a random character; the choice is remembered on this device.
  useEffect(() => {
    const stored = loadAvatar();
    const saved = isAvatarId(stored) ? stored : randomAvatar();
    saveAvatar(saved);
    setAvatar(saved);
  }, []);
  const pickAvatar = (a: string) => {
    saveAvatar(a);
    setAvatar(a);
  };

  const create = (mode: GameMode) => {
    // Eğitim modu on a shared class computer: no name needed.
    const n = name.trim() || (mode === "edu" ? "Öğrenci" : "");
    if (!n) return setError("Önce bir isim gir");
    if (name.trim()) saveName(name);
    getSocket().emit("room:create", { name: n, mode, avatar }, (r) => {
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
    <main className="page">
      <div className="row">
        <Avatar seed="logo-left" avatar="cat" size={56} me />
        <div className="logo">Çizbil</div>
        <Avatar seed="logo-right" avatar="frog" size={56} />
      </div>
      <p className="disp" style={{ fontSize: 20, marginTop: -12 }}>Çizmesi bizden, bilmesi sizden.</p>

      <div className="chunk card butter" style={{ width: "min(920px, 100%)" }}>
        <label className="disp" htmlFor="name">İsmin ve avatarın</label>
        <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ulaş" maxLength={24} />
        {avatar && <AvatarPicker value={avatar} onChange={pickAvatar} />}
      </div>

      <div className="home-grid" style={{ width: "min(1180px, 100%)" }}>
        <div className="chunk card peach">
          <h2>Oda kur</h2>
          <p>Ekranında QR kod çıkar, arkadaşın telefonuyla okutup katılır.</p>
          <div className="mode-list" style={{ marginTop: "auto" }}>
            <button className="btn" onClick={() => create("duel")}>Düello (1v1)</button>
            <span className="mode-note">İki kişi birbirinin kelimesini tahmin eder. Tek tur, 3 turluk ya da 5 turluk maç lobide seçilir.</span>
            <button className="btn white" onClick={() => create("party")}>Parti (grup)</button>
            <span className="mode-note">Kelimeyi AI seçer, herkes aynı çizimi tahmin eder. 2 ile 30 kişi arası.</span>
          </div>
        </div>
        <div className="chunk card lilac">
          <h2>Eğitim (tek bilgisayar)</h2>
          <p>Rakip yok, oda kurmak yok. Sınıfını ve MEB müfredatından bir konu seç: hayvanlar, meslekler, Fen ve Sosyal konuları…</p>
          <div className="row wrap" style={{ marginTop: "auto" }}>
            <button className="btn mint" onClick={() => create("edu")}>Eğitim modunu aç</button>
          </div>
        </div>
        <div className="chunk card mint">
          <h2>Odaya katıl</h2>
          <p>Oda kodunu yaz.</p>
          <div className="row" style={{ marginTop: "auto" }}>
            <input
              className="input grow"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === "Enter" && join()}
              placeholder="ABCDE"
              maxLength={5}
              style={{ letterSpacing: 4 }}
            />
            <button className="btn" onClick={join}>Katıl</button>
          </div>
        </div>
      </div>
      {error && <p className="error-text">{error}</p>}
    </main>
  );
}
