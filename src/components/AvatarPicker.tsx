"use client";
import { AVATAR_COLORS, AVATAR_EYES, AVATAR_MOUTHS, Avatar, avatarCode, parseAvatar, randomAvatar } from "./Avatar";

/** Pick your character next to your name: a color and one of nine faces, or a random one. */
export function AvatarPicker({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const [color, eyes, mouth] = parseAvatar(value) ?? [0, 0, 0];
  const faces = Array.from({ length: AVATAR_EYES * AVATAR_MOUTHS }, (_, i) => [Math.floor(i / AVATAR_MOUTHS), i % AVATAR_MOUTHS] as const);
  return (
    <div className="avatar-picker">
      <div className="avatar-preview">
        <Avatar seed="me" avatar={value} size={76} me />
        <button type="button" className="btn white sm" onClick={() => onChange(randomAvatar())}>
          Rastgele
        </button>
      </div>
      <div className="avatar-options">
        <div className="avatar-row" role="radiogroup" aria-label="Avatar rengi">
          {AVATAR_COLORS.map((c, i) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={i === color}
              aria-label={`Renk ${i + 1}`}
              className={i === color ? "swatch on" : "swatch"}
              style={{ background: c }}
              onClick={() => onChange(avatarCode(i, eyes, mouth))}
            />
          ))}
        </div>
        <div className="avatar-row" role="radiogroup" aria-label="Avatar yüzü">
          {faces.map(([e, m]) => (
            <button
              key={`${e}${m}`}
              type="button"
              role="radio"
              aria-checked={e === eyes && m === mouth}
              aria-label={`Yüz ${e * AVATAR_MOUTHS + m + 1}`}
              className={e === eyes && m === mouth ? "face on" : "face"}
              onClick={() => onChange(avatarCode(color, e, m))}
            >
              <Avatar seed="face" avatar={avatarCode(color, e, m)} size={34} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
