import type { RoomState } from "@/shared/types";
import { categoryById, wordInfo } from "@/shared/curriculum";

/** "Biliyor musun?" card for the finished edu round: the word and one curriculum fact. */
export function EduInfo({ state }: { state: RoomState }) {
  if (state.mode !== "edu" || state.phase !== "finished") return null;
  const word = state.boards[0]?.word;
  if (!word) return null;
  const cat = categoryById(state.edu?.categoryId);
  const info = wordInfo(word, state.edu?.categoryId);
  return (
    <div className="edu-info">
      <b>Biliyor musun?</b>
      <span>{info ?? `Kelime: ${word}`}</span>
      {cat && (
        <small>
          {cat.ders} · {cat.title}
        </small>
      )}
    </div>
  );
}
