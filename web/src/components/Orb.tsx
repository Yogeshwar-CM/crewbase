import type { CSSProperties } from "react";
import type { Bot } from "../types";

export type OrbState = "idle" | "running" | "failed" | "unread";

export interface OrbProps {
  seed: string;
  size?: number;
  state?: OrbState;
  hue?: number;
  className?: string;
  title?: string;
}

/** 10 curated hue swatches (degrees in OKLCH) for New Bot / Bot Settings color pickers */
export const ORB_SWATCH_HUES = [20, 48, 82, 145, 178, 212, 248, 282, 316, 350] as const;

const HUE_OVERRIDE_RE = /^hue:(-?\d+(?:\.\d+)?)$/i;

function normalizeHue(deg: number): number {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

/**
 * Deterministic hash mapping a bot handle/seed to a well-spread 0–359 OKLCH hue.
 */
export function hashSeedToHue(seed: string): number {
  const clean = (seed || "bot").trim().toLowerCase();
  let h = 5381;
  for (let i = 0; i < clean.length; i++) {
    h = Math.imul(h ^ clean.charCodeAt(i), 2654435761);
  }
  h = (h ^ (h >>> 16)) >>> 0;
  return normalizeHue(h % 360);
}

/**
 * Parses `bot.emoji` as `"hue:NNN"` if present; otherwise derives a deterministic
 * hue from `bot.handle`.
 */
export function botHue(
  bot: Pick<Bot, "handle" | "emoji"> | { handle?: string | null; emoji?: string | null },
): number {
  const raw = bot.emoji?.trim();
  if (raw) {
    const match = HUE_OVERRIDE_RE.exec(raw);
    if (match) {
      const parsed = Number.parseFloat(match[1]);
      if (Number.isFinite(parsed)) {
        return normalizeHue(parsed);
      }
    }
  }
  return hashSeedToHue(bot.handle || "bot");
}

/**
 * Returns an inline style object exposing `--bot-hue` so child rows, pane accent lines,
 * and name tints can reference `oklch(var(--bot-tint-l) var(--bot-tint-c) var(--bot-hue))`.
 */
export function botHueStyle(hue: number): CSSProperties {
  return { "--bot-hue": String(Math.round(normalizeHue(hue))) } as CSSProperties;
}

export function Orb({
  seed,
  size = 16,
  state = "idle",
  hue,
  className = "",
  title,
}: OrbProps) {
  const baseHue = Math.round(hue !== undefined ? normalizeHue(hue) : hashSeedToHue(seed));
  const hueLow = Math.round(normalizeHue(baseHue - 30));
  const hueHigh = Math.round(normalizeHue(baseHue + 34));

  const isRunning = state === "running";
  const isFailed = state === "failed";
  const isUnread = state === "unread";

  const wrapperStyle = {
    width: `${size}px`,
    height: `${size}px`,
    "--bot-hue": String(baseHue),
  } as CSSProperties;

  // Soft outer ambient glow in the base hue
  const glowStyle: CSSProperties = {
    background: `radial-gradient(circle, oklch(var(--orb-l-core) var(--orb-chroma) ${baseHue} / var(--orb-glow-alpha)) 0%, oklch(var(--orb-l-mid) var(--orb-chroma) ${hueHigh} / calc(var(--orb-glow-alpha) * 0.35)) 48%, transparent 74%)`,
  };

  // Base luminous sphere gradient (3 neighboring hues with distinct lightness)
  const sphereBaseStyle: CSSProperties = {
    background: [
      `radial-gradient(circle at 32% 28%, oklch(calc(var(--orb-l-core) + 0.1) calc(var(--orb-chroma) * 0.92) ${hueLow}) 0%, transparent 56%)`,
      `radial-gradient(circle at 72% 76%, oklch(var(--orb-l-deep) calc(var(--orb-chroma) * 1.05) ${hueHigh}) 0%, transparent 64%)`,
      `radial-gradient(circle at 50% 50%, oklch(var(--orb-l-mid) var(--orb-chroma) ${baseHue}) 0%, oklch(var(--orb-l-deep) calc(var(--orb-chroma) * 0.9) ${baseHue}) 100%)`,
    ].join(", "),
  };

  // Slowly rotating conic swirl (compositor-only transform: rotate)
  const conicStyle: CSSProperties = {
    background: `conic-gradient(from 28deg, oklch(var(--orb-l-core) var(--orb-chroma) ${hueLow} / 0.55) 0deg, oklch(var(--orb-l-mid) calc(var(--orb-chroma) * 1.1) ${baseHue} / 0.25) 115deg, oklch(var(--orb-l-core) calc(var(--orb-chroma) * 0.95) ${hueHigh} / 0.58) 225deg, oklch(var(--orb-l-deep) var(--orb-chroma) ${baseHue} / 0.35) 310deg, oklch(var(--orb-l-core) var(--orb-chroma) ${hueLow} / 0.55) 360deg)`,
    filter: size >= 36 ? "blur(3px)" : "blur(1px)",
  };

  // Top-left specular highlight (~35% white) + subtle inner rim
  const highlightStyle: CSSProperties = {
    background:
      "radial-gradient(circle at 30% 25%, rgba(255, 255, 255, 0.36) 0%, rgba(255, 255, 255, 0.11) 28%, transparent 58%)",
    boxShadow: "inset 0 0 0 0.75px var(--orb-ring), inset 0 -1.5px 3px rgba(0, 0, 0, 0.22)",
  };

  const unreadDotSize = Math.max(5, Math.round(size * 0.28));

  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`}
      style={wrapperStyle}
      title={title}
      aria-hidden={title ? undefined : true}
      data-orb-state={state}
    >
      {/* Ambient outer glow */}
      <span
        className={`pointer-events-none absolute -inset-[20%] rounded-full ${
          isRunning ? "orb-glow-breathe" : ""
        }`}
        style={glowStyle}
      />

      {/* Clipped sphere */}
      <span
        className={`relative w-full h-full rounded-full overflow-hidden ${
          isRunning ? "orb-breathe" : ""
        }`}
        style={sphereBaseStyle}
      >
        <span
          className={`pointer-events-none absolute -inset-[22%] rounded-full ${
            isRunning ? "orb-spin" : ""
          }`}
          style={conicStyle}
        />
        <span
          className="pointer-events-none absolute inset-0 rounded-full"
          style={highlightStyle}
        />
      </span>

      {/* Failed state: one quick red ring pulse + faint danger ring */}
      {isFailed && (
        <>
          <span
            className="pointer-events-none absolute -inset-[1px] rounded-full border border-danger/80"
            aria-hidden="true"
          />
          <span
            className="pointer-events-none absolute -inset-[2px] rounded-full border-[1.5px] border-danger orb-failed-ring"
            aria-hidden="true"
          />
        </>
      )}

      {/* Unread dot at bottom-right */}
      {isUnread && (
        <span
          className="pointer-events-none absolute -bottom-[1px] -right-[1px] rounded-full ring-[1.5px] ring-sidebar"
          style={{
            width: `${unreadDotSize}px`,
            height: `${unreadDotSize}px`,
            backgroundColor: `oklch(var(--bot-tint-l) var(--bot-tint-c) ${baseHue})`,
          }}
          aria-hidden="true"
        />
      )}
    </span>
  );
}
