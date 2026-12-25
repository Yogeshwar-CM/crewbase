import { useEffect, useMemo, useState, type FormEvent } from "react";
import { BotAvatar } from "../components/BotAvatar";
import { MenuIcon, PlayIcon, PlusIcon, TrashIcon } from "../components/Icons";
import { crewStore } from "../store";
import type { Bot, RoutineView, Skill, Thread } from "../types";
import { formatRelativeTime, humanizeCron } from "../utils";

interface RoutinesPageProps {
  routines: RoutineView[];
  bots: Bot[];
  threads: Thread[];
  skills: Skill[];
  onOpenMobileSidebar: () => void;
  onSelectThread: (threadId: string) => void;
}

const PRESETS = [
  { id: "hourly", label: "Hourly", cron: "0 * * * *" },
  { id: "daily", label: "Daily (09:00)", cron: "0 9 * * *" },
  { id: "weekdays", label: "Weekdays (09:00)", cron: "0 9 * * 1-5" },
  { id: "weekly", label: "Weekly (Mon 09:00)", cron: "0 9 * * 1" },
  { id: "custom", label: "Custom cron", cron: "" },
] as const;

type PresetId = (typeof PRESETS)[number]["id"];

export function RoutinesPage({
  routines,
  bots,
  threads,
  skills,
  onOpenMobileSidebar,
  onSelectThread,
}: RoutinesPageProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showForm, setShowForm] = useState(false);

  // Form state
  const [botId, setBotId] = useState(bots[0]?.id ?? "");
  const [name, setName] = useState("");
  const [preset, setPreset] = useState<PresetId>("weekdays");
  const [customCron, setCustomCron] = useState("0 9 * * 1-5");
  const [prompt, setPrompt] = useState("");
  const [threadId, setThreadId] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Inline delete confirm state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!botId && bots.length > 0) setBotId(bots[0].id);
  }, [bots, botId]);

  const botsById = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots]);
  const threadsById = useMemo(() => new Map(threads.map((t) => [t.id, t])), [threads]);
  const channels = useMemo(() => threads.filter((t) => t.kind === "channel"), [threads]);

  const effectiveSchedule =
    preset === "custom" ? customCron.trim() : PRESETS.find((p) => p.id === preset)!.id;

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!botId || !name.trim() || !prompt.trim() || !effectiveSchedule || submitting) return;
    setSubmitting(true);
    try {
      const created = await crewStore.createRoutine({
        botId,
        name: name.trim(),
        schedule: effectiveSchedule,
        prompt: prompt.trim(),
        threadId: threadId || null,
      });
      if (created) {
        setName("");
        setPrompt("");
        setThreadId("");
        setShowForm(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRunNow = async (id: string) => {
    setRunningId(id);
    try {
      await crewStore.runRoutineNow(id);
    } finally {
      setRunningId(null);
    }
  };

  const handleDelete = async (id: string) => {
    await crewStore.deleteRoutine(id);
    setConfirmDeleteId(null);
  };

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
          <h1 className="page-title plate text-fg m-0" data-t="Routines">Routines</h1>
          <span className="text-xs text-fg-muted hidden sm:inline">
            Scheduled runs while crewbase is running
          </span>
        </div>

        <button
          type="button"
          disabled={bots.length === 0}
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg btn-plate bg-accent hover:bg-accent-hover disabled:opacity-40 text-accent-fg text-xs font-medium transition-colors"
        >
          <PlusIcon className="w-3.5 h-3.5" />
          <span>{showForm ? "Close form" : "New routine"}</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-5xl mx-auto space-y-5">
          {/* New routine form */}
          {showForm && (
            <form
              onSubmit={handleCreate}
              className="rounded-xl bg-surface border border-border-default p-5 space-y-4"
            >
              <div className="text-sm font-semibold text-fg">Create routine</div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label
                    htmlFor="rt-bot"
                    className="block text-xs font-medium text-fg-secondary mb-1"
                  >
                    Bot
                  </label>
                  <select
                    id="rt-bot"
                    value={botId}
                    onChange={(e) => setBotId(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-app border border-border-default text-sm text-fg"
                  >
                    {bots.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} (@{b.handle})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="rt-name"
                    className="block text-xs font-medium text-fg-secondary mb-1"
                  >
                    Name
                  </label>
                  <input
                    id="rt-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Morning brief"
                    className="w-full px-3 py-1.5 rounded-lg bg-app border border-border-default text-sm text-fg placeholder:text-fg-muted"
                  />
                </div>

                <div>
                  <label
                    htmlFor="rt-thread"
                    className="block text-xs font-medium text-fg-secondary mb-1"
                  >
                    Target thread
                  </label>
                  <select
                    id="rt-thread"
                    value={threadId}
                    onChange={(e) => setThreadId(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-app border border-border-default text-sm text-fg"
                  >
                    <option value="">Bot’s DM (default)</option>
                    {channels.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        #{ch.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Schedule selector */}
              <div>
                <span className="block text-xs font-medium text-fg-secondary mb-1.5">Schedule</span>
                <div className="flex flex-wrap gap-1.5">
                  {PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setPreset(p.id);
                        if (p.cron) setCustomCron(p.cron);
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                        preset === p.id
                          ? "bg-accent-soft text-accent-text border-accent"
                          : "bg-elevated/60 text-fg-secondary border-border-subtle hover:bg-hover"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                {preset === "custom" && (
                  <div className="mt-2 flex items-center gap-2.5">
                    <input
                      aria-label="Custom cron expression"
                      type="text"
                      required
                      value={customCron}
                      onChange={(e) => setCustomCron(e.target.value)}
                      placeholder="0 9 * * 1-5"
                      className="w-56 px-3 py-1.5 rounded-lg bg-app border border-border-default text-sm font-mono text-fg"
                    />
                    <span className="text-xs text-fg-muted">
                      {humanizeCron(customCron)}
                    </span>
                  </div>
                )}
              </div>

              {/* Prompt */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="rt-prompt" className="text-xs font-medium text-fg-secondary">
                    Prompt <span className="text-fg-muted font-normal">(supports /skill)</span>
                  </label>
                  {skills.length > 0 && (
                    <div className="flex items-center gap-1 flex-wrap">
                      {skills.slice(0, 5).map((s) => (
                        <button
                          key={s.name}
                          type="button"
                          onClick={() =>
                            setPrompt((prev) =>
                              prev.startsWith("/") ? `/${s.name} ` : `/${s.name} ${prev}`.trimEnd() + " ",
                            )
                          }
                          className="px-1.5 py-0.5 rounded bg-elevated hover:bg-hover border border-border-subtle font-mono text-[11px] text-fg-secondary"
                        >
                          /{s.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <textarea
                  id="rt-prompt"
                  required
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="/daily-brief Summarize overnight activity and highlight anything needing attention."
                  className="w-full px-3 py-2 rounded-lg bg-app border border-border-default text-sm text-fg placeholder:text-fg-muted resize-y"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="px-3.5 py-1.5 rounded-lg text-xs text-fg-secondary hover:bg-hover"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !name.trim() || !prompt.trim() || !botId}
                  className="px-4 py-1.5 rounded-lg btn-plate bg-accent hover:bg-accent-hover disabled:opacity-40 text-accent-fg text-xs font-medium"
                >
                  {submitting ? "Creating…" : "Create routine"}
                </button>
              </div>
            </form>
          )}

          {/* Routines table */}
          {routines.length === 0 ? (
            <div className="rounded-xl bg-surface border border-border-subtle py-12 px-6 text-center space-y-2">
              <div className="text-sm font-medium text-fg">No routines yet</div>
              <p className="text-xs text-fg-muted max-w-md mx-auto m-0">
                Schedule bots to post daily briefs, check repos, or run skills automatically on a
                cron schedule.
              </p>
              {bots.length > 0 && !showForm && (
                <button
                  type="button"
                  onClick={() => setShowForm(true)}
                  className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg btn-plate bg-accent hover:bg-accent-hover text-accent-fg text-xs font-medium"
                >
                  <PlusIcon className="w-3.5 h-3.5" />
                  <span>Create your first routine</span>
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-surface border border-border-subtle overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border-subtle text-[11px] font-semibold uppercase tracking-wider text-fg-muted bg-elevated/40">
                      <th className="py-2.5 px-4">Routine</th>
                      <th className="py-2.5 px-3">Bot</th>
                      <th className="py-2.5 px-3">Schedule</th>
                      <th className="py-2.5 px-3">Next run</th>
                      <th className="py-2.5 px-3">Last run</th>
                      <th className="py-2.5 px-3 text-center">Enabled</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle text-xs">
                    {routines.map((r) => {
                      const bot = botsById.get(r.botId);
                      const targetThread = threadsById.get(r.threadId);
                      const isConfirming = confirmDeleteId === r.id;

                      return (
                        <tr key={r.id} className="hover:bg-hover/40 transition-colors">
                          <td className="py-3 px-4 max-w-[260px]">
                            <div className="font-medium text-fg text-[13px] truncate">{r.name}</div>
                            <div className="text-[11px] text-fg-muted truncate mt-0.5" title={r.prompt}>
                              {r.prompt}
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <BotAvatar icon={bot?.emoji} name={bot?.name} provider={bot?.provider} size="xs" />
                              <span className="text-fg font-medium">{bot?.name ?? "Unknown"}</span>
                            </div>
                            {targetThread && (
                              <button
                                type="button"
                                onClick={() => onSelectThread(targetThread.id)}
                                className="text-[11px] text-fg-muted hover:text-accent-text font-mono mt-0.5"
                              >
                                {targetThread.kind === "channel" ? `#${targetThread.name}` : "DM"}
                              </button>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="font-mono text-fg">{r.schedule}</div>
                            <div className="text-[11px] text-fg-muted">
                              {humanizeCron(r.schedule)}
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-fg-secondary">
                            {r.enabled
                              ? formatRelativeTime(r.nextRunAt, nowMs)
                              : "Paused"}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-fg-muted">
                            {formatRelativeTime(r.lastRunAt, nowMs)}
                          </td>
                          <td className="py-3 px-3 text-center">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={r.enabled}
                              aria-label={`Toggle routine ${r.name}`}
                              onClick={() =>
                                void crewStore.updateRoutine(r.id, { enabled: !r.enabled })
                              }
                              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                                r.enabled ? "bg-accent" : "bg-border-strong"
                              }`}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                                  r.enabled ? "translate-x-4.5" : "translate-x-1"
                                }`}
                              />
                            </button>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-right">
                            {isConfirming ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 rounded text-fg-muted hover:text-fg hover:bg-hover"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(r.id)}
                                  className="px-2 py-1 rounded bg-danger text-white font-medium"
                                >
                                  Delete
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={runningId === r.id}
                                  onClick={() => void handleRunNow(r.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-elevated hover:bg-hover border border-border-subtle text-fg font-medium disabled:opacity-40 transition-colors"
                                >
                                  <PlayIcon className="w-3 h-3" />
                                  <span>{runningId === r.id ? "Running…" : "Run now"}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(r.id)}
                                  aria-label={`Delete routine ${r.name}`}
                                  title="Delete routine"
                                  className="p-1.5 rounded-md text-fg-muted hover:text-danger-text hover:bg-danger-soft transition-colors"
                                >
                                  <TrashIcon className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
