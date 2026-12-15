// The voice orb: TeamVoice's one expressive element. It breathes when idle and swells with the live mic level.

interface Props {
  size?: number;
  level?: number; // 0..1 live input level
  state?: "idle" | "listening" | "thinking" | "speaking";
  label?: string;
}

export function Orb({ size = 160, level = 0, state = "idle", label }: Props) {
  const scale = 1 + level * 0.28;
  return (
    <div
      className={`orb orb--${state}`}
      style={{ width: size, height: size, ["--orb-scale" as string]: scale }}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <div className="orb__halo" />
      <div className="orb__body">
        <div className="orb__swirl" />
        <div className="orb__gloss" />
      </div>
    </div>
  );
}
