import type { CSSProperties } from "react";
import { Face } from "../faces/Face";
import { hueOf, INKS, resolveFace, type FaceState } from "../faces/core";
import { faceForHandle } from "../faces/registry";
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
  const spec = resolveFace(bot.handle || "bot", bot.emoji);
  return Math.round(hueOf(INKS[spec.ink].hex));
}

export function hashSeedToHue(seed: string): number {
  return botHue({ handle: seed });
}

export function botHueStyle(hue: number): CSSProperties {
  return { "--bot-hue": String(Math.round(((hue % 360) + 360) % 360)) } as CSSProperties;
}

function toFaceState(state: OrbState): FaceState {
  if (state === "running") return "working";
  if (state === "unread") return "idle";
  return state;
}

/** A bot's face, looked up by handle. Name kept so existing call sites work. */
export function Orb({ seed, size = 16, state = "idle", className = "", title }: OrbProps) {
  return (
    <Face
      spec={faceForHandle(seed)}
      size={size}
      state={toFaceState(state)}
      unread={state === "unread"}
      className={className}
      title={title}
    />
  );
}
