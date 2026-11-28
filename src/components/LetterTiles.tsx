/** Letter tiles for a secret word. `word` given -> letters shown (open = butter, else dim). */
export function LetterTiles({ pattern, word, open }: { pattern: number[]; word?: string | null; open?: boolean }) {
  const words = word ? word.trim().toLocaleUpperCase("tr").split(/\s+/) : null;
  return (
    <div className="tiles">
      {pattern.map((len, wi) => (
        <span key={wi} style={{ display: "contents" }}>
          {wi > 0 && <span className="tile-gap" />}
          {Array.from({ length: len }, (_, li) => {
            const ch = words?.[wi] ? [...words[wi]][li] : undefined;
            return (
              <span key={li} className={`tile${ch && open ? " open" : ""}${ch && !open ? " dim" : ""}`}>
                {ch ?? ""}
              </span>
            );
          })}
        </span>
      ))}
    </div>
  );
}
