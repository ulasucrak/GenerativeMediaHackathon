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
  const seg = <K extends "stepSeconds" | "stages" | "guessesPerStep" | "pickSeconds" | "winsNeeded">(key: K, label: string, suffix = "") => (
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
            {v}
            {suffix}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="settings">
      <strong className="disp">Ayarlar{editable ? "" : " (oda sahibi değiştirir)"}</strong>
      {mode === "match" && seg("winsNeeded", "Kazanmak için tur")}
      {mode === "match" && seg("pickSeconds", "Kelime seçme (sn)")}
      {seg("stepSeconds", mode === "match" ? "Round süresi (sn)" : "Adım süresi (sn)")}
      {seg("stages", mode === "match" ? "Round sayısı" : "Parça sayısı")}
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
