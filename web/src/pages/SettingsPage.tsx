import { useState } from "react";
import type { SseStatus } from "../api";
import { MenuIcon, ResetIcon } from "../components/Icons";
import { ProviderBadge } from "../components/ProviderBadge";
import { crewStore } from "../store";
import type { Bot, ProviderInfo, RoutineView, Skill, Thread } from "../types";

interface SettingsPageProps {
  providers: ProviderInfo[];
  bots: Bot[];
  threads: Thread[];
  routines: RoutineView[];
  skills: Skill[];
  sseStatus: SseStatus;
  onOpenMobileSidebar: () => void;
}

export function SettingsPage({
  providers,
  bots,
  threads,
  routines,
  skills,
  sseStatus,
  onOpenMobileSidebar,
}: SettingsPageProps) {
  const [refreshing, setRefreshing] = useState(false);

  const handleRefreshProviders = async () => {
    setRefreshing(true);
    try {
      await crewStore.refreshProviders();
      crewStore.pushToast("Providers refreshed", "info");
    } finally {
      setRefreshing(false);
    }
  };

  const channelsCount = threads.filter((t) => t.kind === "channel").length;

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full bg-app">
      <header className="h-12 px-4 sm:px-6 flex items-center justify-between gap-3 border-b border-border-subtle shrink-0">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            className="md:hidden p-1.5 -ml-1.5 rounded-md text-fg-muted hover:text-fg hover:bg-hover"
            aria-label="Open sidebar"
          >
            <MenuIcon className="w-4 h-4" />
          </button>
          <h1 className="text-[14.5px] font-semibold text-fg m-0">Settings</h1>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-3xl mx-auto space-y-6">
          {/* Providers section */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-fg m-0">Agent CLI Providers</h2>
                <p className="text-xs text-fg-muted mt-0.5 mb-0">
                  crewbase drives the agent CLIs installed and authenticated on this machine.
                </p>
              </div>
              <button
                type="button"
                disabled={refreshing}
                onClick={() => void handleRefreshProviders()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-elevated hover:bg-hover border border-border-subtle text-xs text-fg-secondary hover:text-fg disabled:opacity-40 transition-colors"
              >
                <ResetIcon className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
                <span>{refreshing ? "Checking…" : "Re-detect"}</span>
              </button>
            </div>

            <div className="rounded-xl bg-surface border border-border-subtle divide-y divide-border-subtle overflow-hidden">
              {providers.map((p) => (
                <div
                  key={p.id}
                  className="px-4 py-3.5 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          p.installed ? "bg-success" : "bg-fg-muted/40"
                        }`}
                      />
                      <span className="text-[13.5px] font-medium text-fg">{p.label}</span>
                      <ProviderBadge provider={p.id} compact />
                    </div>
                    <div className="text-xs font-mono text-fg-muted truncate pl-4">
                      {p.installed
                        ? `${p.binary} · ${p.version ?? "installed"}`
                        : `Not found — ${p.hint}`}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${
                      p.installed
                        ? "bg-success-soft text-success-text"
                        : "bg-elevated text-fg-muted"
                    }`}
                  >
                    {p.installed ? "Installed" : "Not installed"}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* Local instance summary */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-fg m-0">Workspace</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: "Bots", value: bots.length },
                { label: "Channels", value: channelsCount },
                { label: "Routines", value: routines.length },
                { label: "Skills", value: skills.length },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl bg-surface border border-border-subtle px-4 py-3"
                >
                  <div className="text-xs text-fg-muted">{stat.label}</div>
                  <div className="text-xl font-semibold text-fg mt-0.5 tabular-nums">
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Connection & Auth */}
          <section className="rounded-xl bg-surface border border-border-subtle p-4 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-fg">Local session</div>
              <div className="text-xs text-fg-muted">
                Event stream:{" "}
                <span className="font-mono text-fg-secondary">{sseStatus}</span> · Token saved in
                browser localStorage
              </div>
            </div>
            <button
              type="button"
              onClick={() => crewStore.signOut()}
              className="px-3 py-1.5 rounded-lg border border-border-default hover:bg-hover text-xs text-fg-secondary hover:text-fg transition-colors"
            >
              Clear token
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}
