import type { SVGProps } from "react";
import type { ProviderId } from "../types";
import { Orb, botHue, type OrbState } from "./Orb";

export { Orb, botHue, hashSeedToHue, ORB_SWATCH_HUES, botHueStyle } from "./Orb";

/**
 * Legacy glyph definitions retained temporarily so Agent B's dialogs/drawers continue
 * compiling until B migrates them to the 10-swatch Orb color picker.
 */
export type BotIconId =
  | "compass"
  | "terminal"
  | "search"
  | "code"
  | "cpu"
  | "layers"
  | "shield"
  | "git"
  | "globe"
  | "sliders"
  | "zap"
  | "box";

export const BOT_ICON_OPTIONS: { id: BotIconId; label: string }[] = [
  { id: "terminal", label: "Terminal" },
  { id: "compass", label: "Plan" },
  { id: "code", label: "Code" },
  { id: "search", label: "Review" },
  { id: "cpu", label: "Compute" },
  { id: "layers", label: "Stack" },
  { id: "git", label: "Git" },
  { id: "shield", label: "Security" },
  { id: "globe", label: "Web" },
  { id: "zap", label: "Fast" },
  { id: "sliders", label: "Ops" },
  { id: "box", label: "Build" },
];

const VALID_ICON_IDS = new Set<string>(BOT_ICON_OPTIONS.map((o) => o.id));

export function resolveBotIconId(raw?: string | null): BotIconId | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (VALID_ICON_IDS.has(trimmed)) return trimmed as BotIconId;
  return null;
}

export function BotGlyph({
  icon,
  className = "w-3.5 h-3.5",
}: { icon: BotIconId } & SVGProps<SVGSVGElement>) {
  const hue = botHue({ handle: icon });
  return (
    <span className={`inline-flex items-center justify-center ${className}`} aria-hidden="true">
      <Orb seed={icon} hue={hue} size={14} />
    </span>
  );
}

const SIZE_MAP = {
  xs: 18,
  sm: 22,
  md: 32,
  lg: 56,
} as const;

/**
 * Compatibility wrapper re-exporting `<Orb />` for unmigrated call sites in B/C files.
 */
export function BotAvatar({
  icon,
  name,
  size = "sm",
  state = "idle",
  className = "",
}: {
  icon?: string | null;
  name?: string;
  provider?: ProviderId;
  size?: "xs" | "sm" | "md" | "lg";
  state?: OrbState;
  className?: string;
}) {
  const seed = name?.trim().toLowerCase() || "bot";
  const hue = botHue({ handle: seed, emoji: icon });
  return <Orb seed={seed} hue={hue} size={SIZE_MAP[size]} state={state} className={className} />;
}
