import type { CSSProperties } from "react";
import { hueOf, INKS, type FaceState } from "../faces/core";
import { nameForHandle } from "../faces/registry";
import type { Bot } from "../types";

export type OrbState = "idle" | "running" | "failed" | "unread" | FaceState;

export interface OrbProps {
  seed: string;
  size?: number;
  state?: OrbState;
  /** Kept for older call sites; the face's ink decides the color now. */
  hue?: number;
  className?: string;
  title?: string;
}

/** Ink hues, for any picker that still offers plain colors. */
export const ORB_SWATCH_HUES = INKS.map((ink) => Math.round(hueOf(ink.hex)));

/** Hue of the bot's body ink. Chrome tints (pane accents, names) follow it. */
export function botHue(
  bot: Pick<Bot, "handle" | "emoji"> | { handle?: string | null; emoji?: string | null },
): number {
  // Eight hues spread round the wheel, picked by the handle, so teammates rarely look alike.
  const key = (bot.handle || "bot").toLowerCase();
  let x = 2166136261;
  for (const c of key) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0;
  return MARK_HUES[x % MARK_HUES.length];
}

const MARK_HUES = [152, 300, 345, 185, 215, 28, 262, 95];

export function hashSeedToHue(seed: string): number {
  return botHue({ handle: seed });
}

export function botHueStyle(hue: number): CSSProperties {
  return { "--bot-hue": String(Math.round(((hue % 360) + 360) % 360)) } as CSSProperties;
}

type MarkStatus = "idle" | "running" | "failed" | "unread" | "waiting" | "offline";

function toStatus(state: OrbState): MarkStatus {
  if (state === "running" || state === "working" || state === "thinking" || state === "talking") return "running";
  if (state === "failed") return "failed";
  if (state === "unread") return "unread";
  if (state === "offline") return "offline";
  return "idle";
}

/**
 * A bot's mark: its initial on a tile in the bot's colour, with a small status dot.
 * Name kept as Orb so existing call sites work.
 */
export function Orb({ seed, size = 16, state = "idle", hue, className = "", title }: OrbProps) {
  const name = nameForHandle(seed);
  const letter = (name.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase();
  const h = hue ?? botHue({ handle: seed });
  const status = toStatus(state);
  const dot = Math.max(6, Math.round(size * 0.3));
  return (
    <span
      className={`mark ${className}`}
      data-status={status}
      title={title}
      aria-hidden={title ? undefined : true}
      style={
        {
          width: size,
          height: size,
          fontSize: Math.max(8, Math.round(size * 0.46)),
          borderRadius: Math.max(3, Math.round(size * 0.27)),
          "--mark-h": String(Math.round(((h % 360) + 360) % 360)),
          "--dot": `${dot}px`,
        } as CSSProperties
      }
    >
      {letter}
      {status !== "idle" && status !== "offline" && size >= 14 && <span className="mark-dot" />}
    </span>
  );
}
