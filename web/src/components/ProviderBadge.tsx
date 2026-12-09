import type { ProviderId } from "../types";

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

export function ProviderBadge({
  provider,
  compact = false,
}: {
  provider: ProviderId;
  compact?: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center rounded border font-medium leading-none shrink-0 ${STYLES[provider]} ${
        compact ? "px-1.5 py-[3px] text-[10px]" : "px-1.5 py-0.5 text-[11px]"
      }`}
    >
      {LABELS[provider] ?? provider}
    </span>
  );
}
