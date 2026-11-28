"use client";
import { useMemo, useState } from "react";
import type { GameSettings, RoomState } from "@/shared/types";
import { GRADES, categoriesForGrade, categoryById, type Ders } from "@/shared/curriculum";
import { SettingsPanel } from "@/components/SettingsPanel";

const DERS_SHORT: Record<Ders, string> = {
  "Hayat Bilgisi": "Hayat Bilgisi",
  "Fen Bilimleri": "Fen",
  "Sosyal Bilgiler": "Sosyal",
  Matematik: "Matematik",
  İngilizce: "İngilizce",
};

/**
 * Eğitim modu konu seçimi (tek cihaz): sınıf → ders → konu, sonra "Başla".
 * Used by the desktop room page and the phone layout alike.
 */
export function EduLobby({
  state,
  onConfig,
  onStart,
  onSettings,
  onLeave,
  compact,
}: {
  state: RoomState;
  onConfig: (grade: number, categoryId: string | null) => void;
  onStart: () => void;
  onSettings: (patch: Partial<GameSettings>) => void;
  onLeave: () => void;
  compact?: boolean;
}) {
  const edu = state.edu!;
  const [ders, setDers] = useState<Ders | "all">("all");
  const [showSettings, setShowSettings] = useState(false);
  const cats = useMemo(() => categoriesForGrade(edu.grade), [edu.grade]);
  const dersList = [...new Set(cats.map((c) => c.ders))];
  const shown = cats.filter((c) => ders === "all" || c.ders === ders);
  const selected = categoryById(edu.categoryId);
  const me = state.players[0];

  const pickGrade = (g: number) => {
    const keep = selected && g >= selected.grades[0] && g <= selected.grades[1] ? selected.id : null;
    setDers("all");
    onConfig(g, keep);
  };

  return (
    <div className={`edu${compact ? " compact" : ""}`}>
      <header className="edu-head">
        <div>
          <h1 className="edu-title">Eğitim modu</h1>
          <p className="edu-sub">MEB müfredatındaki konulardan kelimeler. AI parça parça çizer, sen tahmin edersin.</p>
        </div>
        <div className="row wrap edu-head-actions">
          {me && (
            <span className="pill">
              {me.name} · {me.score} puan
            </span>
          )}
          {edu.played > 0 && (
            <span className="pill">
              {edu.solved}/{edu.played} bildin
            </span>
          )}
          <button className="btn white sm" onClick={() => setShowSettings((v) => !v)}>
            Ayarlar
          </button>
          <button className="btn white sm" onClick={onLeave}>
            Çık
          </button>
        </div>
      </header>

      {showSettings && (
        <div className="chunk card edu-settings">
          <SettingsPanel mode={state.mode} settings={state.settings} editable onChange={onSettings} />
        </div>
      )}

      <section className="edu-step">
        <span className="edu-label">1. Sınıfını seç</span>
        <div className="edu-grades" role="radiogroup" aria-label="Sınıf">
          {GRADES.map((g) => (
            <button key={g} role="radio" aria-checked={edu.grade === g} className={`edu-grade${edu.grade === g ? " on" : ""}`} onClick={() => pickGrade(g)}>
              <b>{g}</b>
              <span>sınıf</span>
            </button>
          ))}
        </div>
        <span className="edu-level">{edu.grade <= 4 ? "İlkokul" : "Ortaokul"}</span>
      </section>

      <section className="edu-step grow-step">
        <div className="edu-step-head">
          <span className="edu-label">2. Konu seç</span>
          <div className="edu-ders">
            <button className={ders === "all" ? "on" : ""} onClick={() => setDers("all")}>
              Tümü
            </button>
            {dersList.map((d) => (
              <button key={d} className={ders === d ? "on" : ""} onClick={() => setDers(d)}>
                {DERS_SHORT[d]}
              </button>
            ))}
          </div>
        </div>
        <div className="edu-cats">
          {shown.map((c) => (
            <button key={c.id} className={`edu-cat ${c.color}${c.id === edu.categoryId ? " on" : ""}`} onClick={() => onConfig(edu.grade, c.id)}>
              <span className="edu-cat-ders">{c.ders}</span>
              <b className="edu-cat-title">{c.title}</b>
              <span className="edu-cat-unite">{c.unite}</span>
              <span className="edu-cat-count">{new Set(c.words.map(([w]) => w)).size} kelime</span>
            </button>
          ))}
        </div>
      </section>

      <footer className="chunk edu-go">
        <div className="grow">
          {selected ? (
            <>
              <b className="disp">{selected.title}</b>
              <span className="muted">
                {" "}
                · {edu.nextReady ? "İlk çizim hazır!" : "İlk çizim hazırlanıyor…"}
              </span>
              <p className="muted edu-go-rule">
                AI kelimeyi {state.settings.stages} parçada çizer. Her parçada {state.settings.guessesPerStep} tahmin hakkın var, Türkçe
                karakter yazmasan da olur.
              </p>
            </>
          ) : (
            <span className="disp">Başlamak için bir konu seç.</span>
          )}
        </div>
        <button className="btn mint edu-start" disabled={!selected} onClick={onStart}>
          Başla
        </button>
      </footer>
      {state.log.at(-1) && <p className="muted">{state.log.at(-1)}</p>}
    </div>
  );
}
