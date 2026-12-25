import { useState } from "react";
import type { SseStatus } from "../api";
import { MenuIcon, ResetIcon } from "../components/Icons";
import { ProviderBadge } from "../components/ProviderBadge";
import { crewStore, useCrewSelector, shallowEqualObj } from "../store";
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
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const upd = useCrewSelector(
    (s) => ({ version: s.version, update: s.update, enabled: s.updateChecksEnabled }),
    shallowEqualObj,
  );

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const info = await crewStore.checkForUpdate(true);
      if (info?.newer) crewStore.openUpdateNotes();
      else if (info?.disabled) crewStore.pushToast("Update checks are turned off on this computer (CREWBASE_NO_UPDATE_CHECK)", "info");
      else if (info && !info.error) crewStore.pushToast(`You're on the latest version (${info.current})`, "info");
      else crewStore.pushToast("Couldn't reach GitHub to check for updates", "error");
    } finally {
      setCheckingUpdate(false);
    }
  };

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
          <h1 className="page-title plate text-fg m-0" data-t="Settings">Settings</h1>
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
                      {p.installed ? `${p.binary} · ${p.version ?? "installed"}` : "Not installed on this computer"}
                    </div>
                    {(!p.installed ? p.installCommand : p.auth === "signed-out" ? p.signInCommand : undefined) && (
                      <div className="pl-4 pt-1 flex items-center gap-2 text-xs text-fg-secondary">
                        <span>{p.installed ? "Sign in:" : "Install:"}</span>
                        <code className="px-1.5 py-0.5 rounded bg-code-bg border border-border-subtle font-mono text-[11.5px] text-fg select-all">
                          {p.installed ? p.signInCommand : p.installCommand}
                        </code>
                        <button
                          type="button"
                          onClick={() => void navigator.clipboard?.writeText((p.installed ? p.signInCommand : p.installCommand) ?? "")}
                          className="px-1.5 py-0.5 rounded bg-elevated hover:bg-hover border border-border-subtle text-[11px] transition-colors"
                        >
                          Copy
                        </button>
                      </div>
                    )}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${
                      !p.installed
                        ? "bg-elevated text-fg-muted"
                        : p.auth === "signed-out"
                          ? "bg-warning-soft text-warning-text"
                          : "bg-success-soft text-success-text"
                    }`}
                    title={p.auth === "unknown" ? "This CLI keeps its login where Crewbase can't see it" : undefined}
                  >
                    {!p.installed ? "Not installed" : p.auth === "signed-out" ? "Needs sign-in" : p.auth === "signed-in" ? "Ready" : "Installed"}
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

          {/* Updates */}
          <section className="rounded-xl bg-surface border border-border-subtle p-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-semibold text-fg">Updates</div>
                <div className="text-xs text-fg-muted">
                  {upd.update?.newer && upd.update.latest
                    ? `Version ${upd.update.latest} is out. You have ${upd.version}.`
                    : `You have version ${upd.version}.`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleCheckUpdate()}
                disabled={checkingUpdate}
                className="shrink-0 px-3 py-1.5 rounded-lg border border-border-default hover:bg-hover text-xs text-fg-secondary hover:text-fg transition-colors disabled:opacity-60"
              >
                {checkingUpdate ? "Checking…" : upd.update?.newer ? "See what's new" : "Check now"}
              </button>
            </div>
            <label className="flex items-center gap-2 text-xs text-fg-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={upd.enabled}
                onChange={(e) => crewStore.setUpdateChecksEnabled(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              Check GitHub for new versions every few hours. Only the app version is sent, never your bots or chats.
            </label>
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
