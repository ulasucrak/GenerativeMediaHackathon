"use client";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { IconCrown } from "@/components/Icons";
import { QrCode } from "@/components/QrCode";
import type { MobileRoomProps } from "./MobileRoom";
import { MuteButton } from "./MobileTop";

/** Phone lobby: players, word pick and the start button always in reach at the bottom. */
export function MobileLobby(p: MobileRoomProps & { keyboard: boolean }) {
  const { state, playerId, me } = p;
  const wordInput = useRef<HTMLInputElement>(null);
  // Keyboard open: only the word card is shown (see .m-lobby.kb), keep its field in view.
  useEffect(() => {
    if (p.keyboard && document.activeElement === wordInput.current) wordInput.current?.scrollIntoView({ block: "center" });
  }, [p.keyboard]);
  const duel = state.mode === "duel";
  const picked = !!(me?.hasPickedWord && p.myWord);
  const [changing, setChanging] = useState(false);
  const showPicker = duel && (!picked || changing);
  const [copied, setCopied] = useState(false);

  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: "Çizgi Düellosu", text: `Oda ${state.code}`, url: p.joinUrl });
      else {
        await navigator.clipboard.writeText(p.joinUrl);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }
    } catch {
      /* share sheet closed */
    }
  };

  const pickAndClose = (w: string) => {
    p.pick(w);
    if (w.trim()) setChanging(false);
  };

  const status = p.waitingForOpponent
    ? `${state.log.at(-1) ? `${state.log.at(-1)} ` : ""}Rakip bekleniyor. Aşağıdan davet linkini paylaş.`
    : !p.canStart
      ? "İki oyuncu da kelimesini seçince tur başlar."
      : (p.error ?? state.log.at(-1) ?? "Herkes hazır!");

  return (
    <div className={`m-screen m-lobby${p.keyboard ? " kb" : ""}`}>
      <header className="m-top">
        <button className="btn white sm m-leave" onClick={p.onLeave} aria-label="Odadan çık">
          Çık
        </button>
        <span className="logo-sm m-logo">Çizgi Düellosu</span>
        <span className="pill m-pill">Oda {state.code}</span>
        <MuteButton muted={p.muted} toggle={p.toggleMute} />
      </header>

      <div className="m-scroll">
        <section className="chunk m-card mint">
          <div className="m-card-head">
            <h3>Oyuncular</h3>
            <span className="m-count">
              {state.players.length}
              {duel ? "/2" : ""}
            </span>
          </div>
          {state.players.map((pl) => (
            <div key={pl.id} className="player-row m-player">
              <Avatar seed={pl.id} avatar={pl.avatar} me={pl.id === playerId} size={32} />
              <span className="ellipsis">
                {pl.name}
                {pl.id === playerId && " (sen)"}
              </span>
              {pl.id === state.hostId && <IconCrown />}
              <span className={`m-state${duel && pl.hasPickedWord ? " ok" : ""}`}>
                {duel ? (pl.hasPickedWord ? "Hazır" : "Seçiyor…") : `${pl.score} puan`}
              </span>
              <span className={pl.connected ? "dot" : "dot off"} />
            </div>
          ))}
          {p.waitingForOpponent && (
            <button className="btn white sm m-wide" onClick={share}>
              {copied ? "Link kopyalandı" : "Rakibini davet et"}
            </button>
          )}
        </section>

        {duel ? (
          <section className="chunk m-card peach m-word">
            <div className="m-card-head">
              <h3>Kelimen</h3>
              {picked && !changing && (
                <button className="btn white sm" onClick={() => setChanging(true)}>
                  Değiştir
                </button>
              )}
            </div>
            {picked && !changing ? (
              <div className="m-picked">
                <span className="m-picked-word">{p.myWord}</span>
                <span className="muted">Rakibin bu kelimenin çizimini tahmin edecek.</span>
              </div>
            ) : (
              <p className="m-sub">Rakibin, AI&apos;ın bu kelimeden çizdiği resmi tahmin edecek.</p>
            )}
            {p.wordNotice && <p className="error-text">{p.wordNotice}</p>}
            {showPicker && (
              <>
                <div className="m-suggest">
                  {p.suggestions.map((w) => (
                    <button key={w} className={p.myWord === w ? "btn sm" : "btn sm white"} onClick={() => pickAndClose(w)}>
                      {w}
                    </button>
                  ))}
                  <button className="btn sm lilac" onClick={p.suggest} disabled={p.loadingWords}>
                    {p.loadingWords ? "Öneriliyor…" : p.suggestions.length ? "Başka öner" : "3 kelime öner"}
                  </button>
                </div>
                <form
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    pickAndClose(p.customWord);
                  }}
                >
                  <input
                    ref={wordInput}
                    className="input grow"
                    value={p.customWord}
                    onChange={(e) => p.setCustomWord(e.target.value)}
                    placeholder="ya da kendin yaz"
                    maxLength={40}
                    enterKeyHint="done"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    // The keyboard takes a moment to open; then bring the field into the visible part.
                    onFocus={(e) => {
                      const el = e.currentTarget;
                      setTimeout(() => el.scrollIntoView({ block: "center" }), 350);
                    }}
                  />
                  <button className="btn white" type="submit">
                    Seç
                  </button>
                </form>
              </>
            )}
          </section>
        ) : (
          <section className="chunk m-card peach">
            {state.mode === "match" ? (
              <>
                <h3>Maç modu · BO{state.settings.winsNeeded * 2 - 1}</h3>
                <p className="m-sub">
                  Her turda {state.settings.pickSeconds} sn içinde kelime seçersiniz. AI kelimeyi düellodaki gibi parça parça çizer.{" "}
                  {state.settings.winsNeeded} turu ilk alan kazanır.
                </p>
              </>
            ) : (
              <>
                <h3>Parti modu</h3>
                <p className="m-sub">Kelimeyi AI seçer, herkes aynı çizimi tahmin eder. Erken bilen daha çok puan alır.</p>
              </>
            )}
          </section>
        )}

        {p.lobbyExtra && (
          <details className="m-fold" open={p.isHost}>
            <summary>{p.isHost ? "Ayarlar" : "Ayarlar (oda sahibi değiştirir)"}</summary>
            <div className="m-fold-body m-extra">{p.lobbyExtra}</div>
          </details>
        )}

        <details className="m-fold">
          <summary>Nasıl oynanır?</summary>
          <div className="m-fold-body">
            <span>
              AI kelimeyi {state.settings.stages} parçada çizer, her yeni parçada {state.settings.guessesPerStep} tahmin hakkın olur.
            </span>
            <span>Erken bilen daha çok puan alır: 400, 300, 200, 100.</span>
            {state.settings.jokers && <span>Her jokeri turda bir kez kullanabilirsin.</span>}
          </div>
        </details>

        <details className="m-fold">
          <summary>Davet et: QR ve oda kodu</summary>
          <div className="m-fold-body m-invite">
            <div className="m-qr">{p.baseUrl && <QrCode text={p.joinUrl} size={360} />}</div>
            <div className="code-tiles">
              {[...state.code].map((c, i) => (
                <span key={i} className="tile">
                  {c}
                </span>
              ))}
            </div>
            <button className="btn white sm m-wide" onClick={share}>
              {copied ? "Link kopyalandı" : "Linki paylaş"}
            </button>
          </div>
        </details>
      </div>

      <footer className="m-dock">
        {p.isHost ? (
          <button className="btn m-wide" disabled={!p.canStart} onClick={p.onStart}>
            {state.mode === "match" ? "Maçı başlat" : "Turu başlat"}
          </button>
        ) : (
          <div className="m-wait disp">
            {p.hostName} {state.mode === "match" ? "maçı" : "turu"} başlatacak
          </div>
        )}
        <p className="m-status ellipsis">{status}</p>
      </footer>
    </div>
  );
}
