"use client";
import { AVATAR_IDS } from "@/shared/types";
import { AVATAR_LABELS, Avatar } from "./Avatar";

/** Pick your character next to your name: twelve different avatars, one tap. */
export function AvatarPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <div className="avatar-picker" role="radiogroup" aria-label="Avatarını seç">
      {AVATAR_IDS.map((id) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={id === value}
          aria-label={AVATAR_LABELS[id]}
          title={AVATAR_LABELS[id]}
          className={id === value ? "avatar-choice on" : "avatar-choice"}
          onClick={() => onChange(id)}
        >
          <Avatar seed={id} avatar={id} size={44} me={id === value} />
        </button>
      ))}
    </div>
  );
}
