import type { ProviderId } from "../../types";

export interface ModelSuggestion {
  value: string;
  label: string;
  hint?: string;
}

export interface ProviderModelConfig {
  suggestions: ModelSuggestion[];
  placeholder: string;
  helperText: string;
}

export const PROVIDER_MODEL_CONFIG: Record<ProviderId, ProviderModelConfig> = {
  claude: {
    suggestions: [
      { value: "sonnet", label: "sonnet", hint: "Balanced default" },
      { value: "opus", label: "opus", hint: "Deep reasoning" },
      { value: "haiku", label: "haiku", hint: "Fast & compact" },
    ],
    placeholder: "sonnet, opus, haiku, or full model ID",
    helperText: "Leave empty to use Claude Code's configured default.",
  },
  codex: {
    suggestions: [
      { value: "gpt-6-luna", label: "gpt-6-luna", hint: "Latest frontier" },
      { value: "gpt-5.3-codex", label: "gpt-5.3-codex", hint: "Coding specialist" },
      { value: "gpt-5.2-codex", label: "gpt-5.2-codex", hint: "Fast coding" },
      { value: "o4-mini", label: "o4-mini", hint: "Quick reasoning" },
    ],
    placeholder: "gpt-6-luna or any Codex model",
    helperText: "Leave empty to use Codex CLI's default model.",
  },
  gemini: {
    suggestions: [],
    placeholder: "gemini-2.5-pro",
    helperText: "Enter any Gemini CLI model name, or leave empty for default.",
  },
  opencode: {
    suggestions: [],
    placeholder: "provider/model (e.g. anthropic/claude-sonnet-4-5)",
    helperText: "Use provider/model syntax, or leave empty for default.",
  },
  mock: {
    suggestions: [{ value: "mock-v1", label: "mock-v1", hint: "Built-in demo agent" }],
    placeholder: "Default demo model",
    helperText: "Mock provider simulates streaming replies and tool calls locally.",
  },
};
