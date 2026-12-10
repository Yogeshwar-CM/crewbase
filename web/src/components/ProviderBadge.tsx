import type { ProviderId } from "../types";
import { ClaudeLogo, CodexLogo, GeminiLogo, MockLogo, OpenCodeLogo } from "./Icons";

const LABELS: Record<ProviderId, string> = {
  claude: "Claude",
  codex: "Codex",
  gemini: "Gemini",
  opencode: "opencode",
  mock: "Mock",
};

const STYLES: Record<ProviderId, string> = {
  claude: "badge-claude",
  codex: "badge-codex",
  gemini: "badge-gemini",
  opencode: "badge-opencode",
  mock: "badge-mock",
};

export function ProviderLogo({
  provider,
  className = "w-3 h-3",
}: {
  provider: ProviderId;
  className?: string;
}) {
  switch (provider) {
    case "claude":
      return <ClaudeLogo className={className} />;
    case "codex":
      return <CodexLogo className={className} />;
    case "gemini":
      return <GeminiLogo className={className} />;
    case "opencode":
      return <OpenCodeLogo className={className} />;
    case "mock":
      return <MockLogo className={className} />;
  }
}

export function ProviderBadge({
  provider,
  compact = false,
}: {
  provider: ProviderId;
  compact?: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border font-medium leading-none shrink-0 ${STYLES[provider]} ${
        compact ? "px-1.5 py-[3px] text-[10px]" : "px-2 py-0.5 text-[11px]"
      }`}
    >
      <ProviderLogo provider={provider} className={compact ? "w-2.5 h-2.5" : "w-3 h-3"} />
      <span>{LABELS[provider] ?? provider}</span>
    </span>
  );
}
