import { SETTING_OPTIONS, type GameMode, type GameSettings } from "@/shared/types";

/** Lobby settings. Only the host can change them; others see the current values. */
export function SettingsPanel({
  mode,
  settings,
  editable,
  onChange,
}: {
  mode?: GameMode;
  settings: GameSettings;
  editable: boolean;
  onChange: (patch: Partial<GameSettings>) => void;
}) {
  const seg = <K extends "stepSeconds" | "stages" | "guessesPerStep" | "pickSeconds" | "winsNeeded">(
    key: K,
    label: string,
    fmt: (v: number) => string = String,
  ) => (
    <div className="setting">
      <span className="setting-label">{label}</span>
      <div className="seg" role="radiogroup" aria-label={label}>
        {SETTING_OPTIONS[key].map((v) => (
          <button
            key={v}
            role="radio"
            aria-checked={settings[key] === v}
            className={settings[key] === v ? "on" : ""}
            disabled={!editable}
            onClick={() => onChange({ [key]: v } as Partial<GameSettings>)}
          >
            {fmt(v)}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="settings">
      <strong className="disp">Ayarlar{editable ? "" : " (oda sahibi değiştirir)"}</strong>
      {(mode === "duel" || mode === "match") && seg("winsNeeded", "Tur sayısı", (v) => (v === 1 ? "Tek tur" : `${v * 2 - 1} turluk maç`))}
      {mode === "match" && seg("pickSeconds", "Kelime seçme (sn)")}
      {seg("stepSeconds", "Adım süresi (sn)")}
      {seg("stages", "Parça sayısı")}
      {seg("guessesPerStep", "Adım başı tahmin")}
      <div className="setting">
        <span className="setting-label">Jokerler</span>
        <div className="seg">
          <button className={settings.jokers ? "on" : ""} disabled={!editable} onClick={() => onChange({ jokers: true })}>
            Açık
          </button>
          <button className={!settings.jokers ? "on" : ""} disabled={!editable} onClick={() => onChange({ jokers: false })}>
            Kapalı
          </button>
        </div>
      </div>
    </div>
  );
}
