import type { SVGProps } from "react";
import type { ProviderId } from "../types";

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

const LEGACY_EMOJI_MAP: Record<string, BotIconId> = {
  "🧭": "compass",
  "🛠️": "terminal",
  "🛠": "terminal",
  "🔎": "search",
  "🔍": "search",
  "🤖": "cpu",
  "🛰️": "globe",
  "🛰": "globe",
  "⚡": "zap",
  "🧠": "layers",
  "🛡️": "shield",
  "🛡": "shield",
  "📦": "box",
  "💻": "code",
  "⚙️": "sliders",
  "⚙": "sliders",
};

const VALID_ICON_IDS = new Set<string>(BOT_ICON_OPTIONS.map((o) => o.id));

export function resolveBotIconId(raw?: string | null): BotIconId | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (VALID_ICON_IDS.has(trimmed)) return trimmed as BotIconId;
  return LEGACY_EMOJI_MAP[raw.trim()] ?? null;
}

export function BotGlyph({
  icon,
  className = "w-3.5 h-3.5",
  ...props
}: { icon: BotIconId } & SVGProps<SVGSVGElement>) {
  switch (icon) {
    case "compass":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.4" />
          <polygon
            points="10.5,5.5 8.9,8.9 5.5,10.5 7.1,7.1"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "terminal":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
          <rect x="2" y="2.75" width="12" height="10.5" rx="2" stroke="currentColor" strokeWidth="1.4" />
          <path d="M4.75 6.25 7 8 4.75 9.75M8.25 10h2.75" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "search":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
          <circle cx="7.25" cy="7.25" r="4.5" stroke="currentColor" strokeWidth="1.4" />
          <path d="m10.75 10.75 2.75 2.75" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case "code":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
          <path d="M5.5 4.75 2.25 8 5.5 11.25M10.5 4.75 13.75 8 10.5 11.25M9 3.5l-2 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "cpu":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
          <rect x="4.5" y="4.5" width="7" height="7" rx="1.25" stroke="currentColor" strokeWidth="1.4" />
          <path d="M6.25 2v2.5M9.75 2v2.5M6.25 11.5V14M9.75 11.5V14M2 6.25h2.5M2 9.75h2.5M11.5 6.25H14M11.5 9.75H14" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      );
    case "layers":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
          <path d="M8 2.25 13.75 5.5 8 8.75 2.25 5.5 8 2.25Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
          <path d="M2.25 8.5 8 11.75 13.75 8.5M2.25 11.25 8 14.5l5.75-3.25" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "shield":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
          <path d="M8 2 13 4v3.8c0 3-2.1 5.1-5 6.2-2.9-1.1-5-3.2-5-6.2V4l5-2Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      );
    case "git":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
          <circle cx="5" cy="4" r="1.6" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="5" cy="12" r="1.6" stroke="currentColor" strokeWidth="1.4" />
          <circle cx="11.5" cy="6.5" r="1.6" stroke="currentColor" strokeWidth="1.4" />
          <path d="M5 5.6v4.8M11.5 8.1c0 1.8-1.4 2.4-6.5 2.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case "globe":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
          <circle cx="8" cy="8" r="5.75" stroke="currentColor" strokeWidth="1.4" />
          <ellipse cx="8" cy="8" rx="2.6" ry="5.75" stroke="currentColor" strokeWidth="1.25" />
          <path d="M2.5 8h11" stroke="currentColor" strokeWidth="1.25" />
        </svg>
      );
    case "sliders":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
          <path d="M3 4.5h10M3 8h10M3 11.5h10" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
          <circle cx="6" cy="4.5" r="1.4" fill="var(--bg-elevated)" stroke="currentColor" strokeWidth="1.3" />
          <circle cx="10.5" cy="8" r="1.4" fill="var(--bg-elevated)" stroke="currentColor" strokeWidth="1.3" />
          <circle cx="7" cy="11.5" r="1.4" fill="var(--bg-elevated)" stroke="currentColor" strokeWidth="1.3" />
        </svg>
      );
    case "zap":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
          <path d="M8.75 2 3.5 9h4.25l-.5 5L12.5 7H8.25l.5-5Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
        </svg>
      );
    case "box":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true" {...props}>
          <path d="M8 2 13.5 5v6L8 14 2.5 11V5L8 2Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
          <path d="M8 8v6M8 8 13.5 5M8 8 2.5 5" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
      );
  }
}

const PROVIDER_TINT: Record<ProviderId, string> = {
  claude: "text-[#e5956c]",
  codex: "text-[#54d3a7]",
  gemini: "text-[#7ab3ff]",
  opencode: "text-[#d4d4d8]",
  mock: "text-fg-secondary",
};

export function BotAvatar({
  icon,
  name,
  provider,
  size = "sm",
  className = "",
}: {
  icon?: string | null;
  name?: string;
  provider?: ProviderId;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  const iconId = resolveBotIconId(icon);
  const tint = provider ? PROVIDER_TINT[provider] : "text-fg-secondary";

  const boxSizes = {
    xs: "w-4 h-4 rounded",
    sm: "w-6 h-6 rounded-md",
    md: "w-8 h-8 rounded-lg",
    lg: "w-11 h-11 rounded-xl",
  }[size];

  const glyphSizes = {
    xs: "w-2.5 h-2.5",
    sm: "w-3.5 h-3.5",
    md: "w-4 h-4",
    lg: "w-5 h-5",
  }[size];

  const monogramSizes = {
    xs: "text-[9px]",
    sm: "text-[10px]",
    md: "text-[11px]",
    lg: "text-sm",
  }[size];

  const monogram = (name?.trim() || "B").slice(0, 2).toUpperCase();

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 bg-elevated border border-border-default ${boxSizes} ${tint} ${className}`}
      aria-hidden="true"
    >
      {iconId ? (
        <BotGlyph icon={iconId} className={glyphSizes} />
      ) : (
        <span className={`font-mono font-semibold leading-none tracking-tight ${monogramSizes}`}>
          {monogram}
        </span>
      )}
    </span>
  );
}
