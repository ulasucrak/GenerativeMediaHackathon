import { heatBand, type GuessPublic } from "@/shared/types";

const BAND_LABEL = { hot: "sıcak", warm: "ılık", cold: "soğuk" } as const;

/** "Sıcak, öncekinden daha sıcak" for the feedback line; null while the guess is still being rated. */
export function heatText(g: GuessPublic | undefined): string | null {
  if (!g || g.heat === undefined) return null;
  const band = BAND_LABEL[heatBand(g.heat)];
  const trend = g.trend === "warmer" ? ", öncekinden daha sıcak" : g.trend === "colder" ? ", öncekinden daha soğuk" : g.trend === "same" ? ", öncekiyle aynı" : "";
  return `${band[0].toLocaleUpperCase("tr")}${band.slice(1)}${trend}`;
}

/** A wrong guess; colored by how close it was, with an arrow when it got warmer or colder. */
export function GuessChip({ guess }: { guess: GuessPublic }) {
  const band = guess.heat === undefined ? null : heatBand(guess.heat);
  const title = heatText(guess) ?? undefined;
  return (
    <span className={band ? `chip ${band}` : "chip"} title={title}>
      {guess.text}
      {band && (
        <small className="chip-heat">
          {BAND_LABEL[band]}
          {guess.trend === "warmer" ? " ↑" : guess.trend === "colder" ? " ↓" : ""}
        </small>
      )}
    </span>
  );
}
