import type { ProviderInfo } from "../types";
import { PlusIcon } from "./Icons";
import { ProviderBadge } from "./ProviderBadge";

export function EmptyCrewState({
  providers,
  onCreateBot,
}: {
  providers: ProviderInfo[];
  onCreateBot: () => void;
}) {
  const realProviders = providers.filter((p) => p.id !== "mock");
  const installedCount = realProviders.filter((p) => p.installed).length;

  return (
    <div className="flex-1 flex items-center justify-center p-6 overflow-y-auto">
      <div className="w-full max-w-xl space-y-5">
        <div className="rounded-2xl bg-surface border border-border-default p-7 space-y-4">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-accent-soft text-accent-text text-xs font-medium">
            <span>Local-first AI crew</span>
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight text-fg m-0">
              Your crew lives here
            </h1>
            <p className="text-sm text-fg-secondary m-0 leading-relaxed">
              Create persistent, named bots with their own jobs, memory, skills, and scheduled
              routines. Bots run directly on the{" "}
              <strong className="text-fg font-medium">
                Claude Code, Codex, Gemini CLI, and opencode
              </strong>{" "}
              subscriptions you already have — no API keys, no cloud, no extra bill.
            </p>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={onCreateBot}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-accent-fg text-sm font-medium transition-colors cursor-pointer"
            >
              <PlusIcon className="w-4 h-4" />
              <span>Create your first bot</span>
            </button>
          </div>
        </div>

        <div className="rounded-xl bg-surface border border-border-subtle p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-fg-muted m-0">
              Detected agent CLIs
            </h2>
            <span className="text-xs text-fg-muted">
              {installedCount} of {realProviders.length} installed
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {providers.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-elevated/60 border border-border-subtle"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      p.installed ? "bg-success" : "bg-fg-muted/40"
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-fg truncate">{p.label}</div>
                    <div className="text-[11px] text-fg-muted font-mono truncate">
                      {p.installed ? p.version ?? "installed" : p.hint}
                    </div>
                  </div>
                </div>
                <ProviderBadge provider={p.id} compact />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
