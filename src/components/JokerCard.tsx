import type { JokerStatus, JokerType } from "@/shared/types";

const STATUS_TEXT: Partial<Record<JokerStatus, string>> = {
  working: "Hazırlanıyor…",
  used: "Kullanıldı",
  failed: "Çalışmadı",
};

/** A joker button that shows its state: ready, preparing, used or failed. */
export function JokerCard(props: {
  kind: JokerType;
  color?: "sky";
  icon: React.ReactNode;
  title: string;
  desc: string;
  status: JokerStatus | undefined;
  disabled: boolean;
  onUse: () => void;
}) {
  const status = props.status ?? "ready";
  const usable = status === "ready" && !props.disabled;
  return (
    <button
      className={`joker ${props.color ?? ""} ${status}`}
      disabled={!usable}
      onClick={props.onUse}
      title={`${props.title}: ${props.desc}. Her jokeri turda bir kez kullanabilirsin.`}
      data-joker={props.kind}
    >
      {props.icon}
      <span className="joker-text">
        <span>{props.title}</span>
        <small>{STATUS_TEXT[status] ?? props.desc}</small>
      </span>
    </button>
  );
}
