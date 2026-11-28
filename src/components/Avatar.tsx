/**
 * Player characters: twelve different hand-drawn faces in the Pastel Arena look.
 * A player picks one by id; without a pick the character comes from the seed (player id).
 */
import { AVATAR_IDS, type AvatarId } from "@/shared/types";

export const AVATAR_LABELS: Record<AvatarId, string> = {
  cat: "Kedi",
  bear: "Ayı",
  bunny: "Tavşan",
  frog: "Kurbağa",
  penguin: "Penguen",
  fox: "Tilki",
  robot: "Robot",
  ghost: "Hayalet",
  alien: "Uzaylı",
  chick: "Civciv",
  panda: "Panda",
  octopus: "Ahtapot",
};

const INK = "#2a2140";
const CREAM = "#fff7ea";
const PAPER = "#fdfcff";
const BLUSH = "#ff8fa3";

function hash(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h);
}

export const isAvatarId = (v: string | null | undefined): v is AvatarId => (AVATAR_IDS as readonly string[]).includes(v ?? "");

export function randomAvatar(): AvatarId {
  return AVATAR_IDS[Math.floor(Math.random() * AVATAR_IDS.length)];
}

const eyes = (x1: number, x2: number, y: number, r = 2.3) => (
  <>
    <circle cx={x1} cy={y} r={r} fill={INK} />
    <circle cx={x2} cy={y} r={r} fill={INK} />
  </>
);
const cheeks = (x1: number, x2: number, y: number, r = 2.4) => (
  <>
    <circle cx={x1} cy={y} r={r} fill={BLUSH} opacity="0.55" />
    <circle cx={x2} cy={y} r={r} fill={BLUSH} opacity="0.55" />
  </>
);

/** One drawing per character, all in a 48x48 box with the same ink outline. */
const ART: Record<AvatarId, React.ReactNode> = {
  cat: (
    <g stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <path d="M8 18 L10 4 L21 10 Z" fill="#ffb5a0" />
      <path d="M40 18 L38 4 L27 10 Z" fill="#ffb5a0" />
      <circle cx="24" cy="27" r="17" fill="#ffb5a0" />
      <g stroke="none">{eyes(18, 30, 25, 2.4)}</g>
      <path d="M22.4 30 h3.2 l-1.6 2.1 z" fill={BLUSH} strokeWidth="1.2" />
      <path d="M24 32.2 q-3 3 -5 1 M24 32.2 q3 3 5 1" fill="none" strokeWidth="1.8" />
      <path d="M8.5 28 h6 M9 32.5 l6 -1.2 M39.5 28 h-6 M39 32.5 l-6 -1.2" strokeWidth="1.3" opacity="0.55" />
    </g>
  ),
  bear: (
    <g stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <circle cx="11" cy="12" r="6" fill="#e9c08f" />
      <circle cx="37" cy="12" r="6" fill="#e9c08f" />
      <circle cx="24" cy="27" r="17" fill="#e9c08f" />
      <ellipse cx="24" cy="32" rx="7.5" ry="6" fill={CREAM} strokeWidth="1.8" />
      <ellipse cx="24" cy="29.6" rx="2.7" ry="1.9" fill={INK} stroke="none" />
      <path d="M24 31.5 v2.3 M21 35 q3 2 6 0" fill="none" strokeWidth="1.8" />
      <g stroke="none">{eyes(17.5, 30.5, 22.5)}</g>
    </g>
  ),
  bunny: (
    <g stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <ellipse cx="17" cy="11.5" rx="4.6" ry="10" fill="#ffe1ec" />
      <ellipse cx="31" cy="11.5" rx="4.6" ry="10" fill="#ffe1ec" />
      <ellipse cx="17" cy="12" rx="1.7" ry="6" fill="#ff9fc0" stroke="none" />
      <ellipse cx="31" cy="12" rx="1.7" ry="6" fill="#ff9fc0" stroke="none" />
      <circle cx="24" cy="30" r="15" fill="#ffe1ec" />
      <g stroke="none">
        {eyes(18.5, 29.5, 27.5, 2.2)}
        {cheeks(13.5, 34.5, 32)}
      </g>
      <path d="M22.4 31.6 h3.2 l-1.6 1.9 z" fill={BLUSH} strokeWidth="1.2" />
      <rect x="22.1" y="34.6" width="3.8" height="4" rx="0.9" fill="#fff" strokeWidth="1.3" />
    </g>
  ),
  frog: (
    <g stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <circle cx="14" cy="14" r="7.5" fill="#9ee6c5" />
      <circle cx="34" cy="14" r="7.5" fill="#9ee6c5" />
      <ellipse cx="24" cy="29" rx="19" ry="15" fill="#9ee6c5" />
      <circle cx="14" cy="14" r="3.7" fill="#fff" strokeWidth="1.5" />
      <circle cx="34" cy="14" r="3.7" fill="#fff" strokeWidth="1.5" />
      <g stroke="none">
        {eyes(14.6, 34.6, 14.5, 1.7)}
        {cheeks(10.5, 37.5, 30)}
      </g>
      <path d="M13 32 q11 8 22 0" fill="none" strokeWidth="2.6" />
    </g>
  ),
  penguin: (
    <g stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <ellipse cx="24" cy="26" rx="17" ry="19" fill="#7c8cc4" />
      <path d="M24 13 C17 13 12.5 20 12.5 28 C12.5 37 17.5 42.5 24 42.5 S35.5 37 35.5 28 C35.5 20 31 13 24 13 Z" fill={PAPER} stroke="none" />
      <g stroke="none">
        {eyes(19, 29, 23, 2.2)}
        {cheeks(15.5, 32.5, 29)}
      </g>
      <path d="M20.8 27 h6.4 l-3.2 4.4 z" fill="#ffb347" strokeWidth="1.6" />
    </g>
  ),
  fox: (
    <g stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <path d="M7 20 L8 4 L20 11 Z" fill="#ffab73" />
      <path d="M41 20 L40 4 L28 11 Z" fill="#ffab73" />
      <path d="M24 44 C12 40 5 30 7 18 C14 12 34 12 41 18 C43 30 36 40 24 44 Z" fill="#ffab73" />
      <path d="M24 42 C17 39 11 33 9.5 26 C15.5 27 20.5 31 24 36 C27.5 31 32.5 27 38.5 26 C37 33 31 39 24 42 Z" fill={CREAM} stroke="none" />
      <g stroke="none">{eyes(17.5, 30.5, 23)}</g>
      <ellipse cx="24" cy="38" rx="2.5" ry="1.9" fill={INK} stroke="none" />
    </g>
  ),
  robot: (
    <g stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <path d="M24 10 V5" />
      <circle cx="24" cy="4.5" r="2.6" fill="#ffe58f" strokeWidth="2" />
      <rect x="3" y="22" width="5" height="9" rx="1.6" fill="#cdbbff" strokeWidth="2" />
      <rect x="40" y="22" width="5" height="9" rx="1.6" fill="#cdbbff" strokeWidth="2" />
      <rect x="6.5" y="10" width="35" height="32" rx="8" fill="#cdbbff" />
      <rect x="12" y="17.5" width="9.5" height="8.5" rx="2.6" fill={PAPER} strokeWidth="2" />
      <rect x="26.5" y="17.5" width="9.5" height="8.5" rx="2.6" fill={PAPER} strokeWidth="2" />
      <g stroke="none">{eyes(16.8, 31.2, 21.8, 2)}</g>
      <rect x="15" y="30.5" width="18" height="5.5" rx="1.6" fill={PAPER} strokeWidth="1.8" />
      <path d="M19.5 30.5 v5.5 M24 30.5 v5.5 M28.5 30.5 v5.5" strokeWidth="1.6" />
    </g>
  ),
  ghost: (
    <g stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <path d="M8 43 V22 C8 11 15 5 24 5 S40 11 40 22 V43 L34.7 38.5 L29.3 43 L24 38.5 L18.7 43 L13.3 38.5 Z" fill={PAPER} />
      <g stroke="none">
        <ellipse cx="18" cy="20.5" rx="2.8" ry="3.9" fill={INK} />
        <ellipse cx="30" cy="20.5" rx="2.8" ry="3.9" fill={INK} />
        <ellipse cx="24" cy="29.5" rx="3" ry="3.7" fill={INK} />
        {cheeks(13, 35, 27)}
      </g>
    </g>
  ),
  alien: (
    <g stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <path d="M17 10 L13 3.5 M31 10 L35 3.5" strokeWidth="2.5" />
      <circle cx="13" cy="3.5" r="2.2" fill="#ffb3d1" strokeWidth="1.6" />
      <circle cx="35" cy="3.5" r="2.2" fill="#ffb3d1" strokeWidth="1.6" />
      <path d="M24 45 C13 41 6 30 6 21 C6 12 14 7 24 7 S42 12 42 21 C42 30 35 41 24 45 Z" fill="#b9f2a1" />
      <g stroke="none">
        <ellipse cx="16.5" cy="23" rx="5" ry="6.6" transform="rotate(22 16.5 23)" fill={INK} />
        <ellipse cx="31.5" cy="23" rx="5" ry="6.6" transform="rotate(-22 31.5 23)" fill={INK} />
        <circle cx="15" cy="20.5" r="1.5" fill="#fff" />
        <circle cx="30" cy="20.5" r="1.5" fill="#fff" />
      </g>
      <path d="M21 36.5 q3 2 6 0" fill="none" strokeWidth="2" />
    </g>
  ),
  chick: (
    <g stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <path d="M24 10 C22 5.5 19 4.5 18 6.5 M24 10 C24 4.5 27 2.5 29 4.5" fill="none" strokeWidth="2.5" />
      <circle cx="24" cy="27.5" r="17.5" fill="#ffe58f" />
      <g stroke="none">
        {eyes(17, 31, 24, 2.4)}
        {cheeks(12.5, 35.5, 30.5, 2.6)}
      </g>
      <path d="M20.4 28.5 h7.2 l-3.6 5.2 z" fill="#ffa64d" strokeWidth="1.6" />
    </g>
  ),
  panda: (
    <g stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <circle cx="10.5" cy="12" r="6.5" fill={INK} />
      <circle cx="37.5" cy="12" r="6.5" fill={INK} />
      <circle cx="24" cy="27" r="17.5" fill={PAPER} />
      <g stroke="none">
        <ellipse cx="16.5" cy="24.5" rx="5" ry="6.2" transform="rotate(22 16.5 24.5)" fill={INK} />
        <ellipse cx="31.5" cy="24.5" rx="5" ry="6.2" transform="rotate(-22 31.5 24.5)" fill={INK} />
        <circle cx="17" cy="24.5" r="1.9" fill="#fff" />
        <circle cx="31" cy="24.5" r="1.9" fill="#fff" />
        <ellipse cx="24" cy="32" rx="2.7" ry="1.9" fill={INK} />
      </g>
      <path d="M24 33.8 v1.7 M21 36.6 q3 2 6 0" fill="none" strokeWidth="1.8" />
    </g>
  ),
  octopus: (
    <g stroke={INK} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <path
        d="M7 25 C7 13 14 6 24 6 S41 13 41 25 V39 a2.83 2.83 0 0 1 -5.67 0 a2.83 2.83 0 0 1 -5.67 0 a2.83 2.83 0 0 1 -5.67 0 a2.83 2.83 0 0 1 -5.67 0 a2.83 2.83 0 0 1 -5.67 0 a2.83 2.83 0 0 1 -5.65 0 Z"
        fill="#ffb3d1"
      />
      <g stroke="none">
        {eyes(18, 30, 22.5, 2.6)}
        {cheeks(12.5, 35.5, 28)}
      </g>
      <ellipse cx="24" cy="29.5" rx="2.4" ry="2.9" fill={INK} stroke="none" />
    </g>
  ),
};

export function Avatar({
  seed,
  avatar,
  size = 40,
  me = false,
}: {
  seed: string;
  /** The character the player picked; wins over the seed. */
  avatar?: string | null;
  size?: number;
  me?: boolean;
}) {
  const id: AvatarId = isAvatarId(avatar) ? avatar : AVATAR_IDS[hash(seed) % AVATAR_IDS.length];
  return (
    <svg className={me ? "avatar me" : "avatar"} width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      {ART[id]}
    </svg>
  );
}
