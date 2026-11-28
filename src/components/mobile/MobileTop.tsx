import { IconMute, IconSound } from "@/components/Icons";

/** Small round sound toggle used in both mobile headers. */
export function MuteButton({ muted, toggle }: { muted: boolean; toggle: () => void }) {
  return (
    <button className="btn white sm m-icon" aria-label={muted ? "Sesi aç" : "Sesi kapat"} onClick={toggle}>
      {muted ? <IconMute /> : <IconSound />}
    </button>
  );
}
