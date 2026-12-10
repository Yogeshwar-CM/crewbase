import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { crewStore } from "../store";
import type {
  Bot,
  PermissionLevel,
  ProviderId,
  ProviderInfo,
  Run,
  Skill,
  UpdateBotPayload,
} from "../types";
import {
  formatCost,
  formatDuration,
  formatRelativeTime,
  formatTokens,
} from "../utils";
import { BOT_ICON_OPTIONS, BotAvatar, BotGlyph, resolveBotIconId } from "./BotAvatar";
import { AlertIcon, TrashIcon } from "./Icons";
import { Drawer } from "./Modal";
import { ProviderBadge } from "./ProviderBadge";

interface BotSettingsDrawerProps {
  bot: Bot | null;
  onClose: () => void;
  providers: ProviderInfo[];
  skills: Skill[];
  onDeleted: (botId: string) => void;
}

type Tab = "general" | "memory" | "runs";

const PERMISSION_OPTIONS: { id: PermissionLevel; label: string; desc: string }[] = [
  { id: "read-only", label: "Read-only", desc: "Inspect & plan only" },
  { id: "workspace", label: "Workspace", desc: "Write inside workspace" },
  { id: "full", label: "Full", desc: "No approval prompts" },
];

export function BotSettingsDrawer({
  bot,
  onClose,
  providers,
  skills,
  onDeleted,
}: BotSettingsDrawerProps) {
  const [tab, setTab] = useState<Tab>("general");

  // General form state
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("terminal");
  const [job, setJob] = useState("");
  const [provider, setProvider] = useState<ProviderId>("mock");
  const [model, setModel] = useState("");
  const [permission, setPermission] = useState<PermissionLevel>("workspace");
  const [workspace, setWorkspace] = useState("");
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Memory state
  const [memoryPath, setMemoryPath] = useState("");
  const [memoryText, setMemoryText] = useState("");
  const [savedMemoryText, setSavedMemoryText] = useState("");
  const [loadingMemory, setLoadingMemory] = useState(false);
  const [savingMemory, setSavingMemory] = useState(false);

  // Runs state
  const [runs, setRuns] = useState<Run[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(false);

  useEffect(() => {
    if (!bot) return;
    setTab("general");
    setName(bot.name);
    setEmoji(resolveBotIconId(bot.emoji) ?? "terminal");
    setJob(bot.job);
    setProvider(bot.provider);
    setModel(bot.model ?? "");
    setPermission(bot.permission);
    setWorkspace(bot.workspace);
    setSelectedSkills(bot.skills);
    setConfirmDelete(false);
    setDeleting(false);
  }, [bot?.id]);

  useEffect(() => {
    if (!bot || tab !== "memory") return;
    let cancelled = false;
    setLoadingMemory(true);
    api
      .getBotMemory(bot.id)
      .then((res) => {
        if (cancelled) return;
        setMemoryPath(res.path);
        setMemoryText(res.text);
        setSavedMemoryText(res.text);
      })
      .catch((err) => crewStore.handleError(err, "Failed to load memory"))
      .finally(() => {
        if (!cancelled) setLoadingMemory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bot, tab]);

  useEffect(() => {
    if (!bot || tab !== "runs") return;
    let cancelled = false;
    setLoadingRuns(true);
    api
      .listBotRuns(bot.id)
      .then((list) => {
        if (!cancelled) setRuns(list);
      })
      .catch((err) => crewStore.handleError(err, "Failed to load runs"))
      .finally(() => {
        if (!cancelled) setLoadingRuns(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bot, tab]);

  if (!bot) return null;

  const toggleSkill = (skillName: string) => {
    setSelectedSkills((prev) =>
      prev.includes(skillName) ? prev.filter((s) => s !== skillName) : [...prev, skillName],
    );
  };

  const handleSaveGeneral = async (e: FormEvent) => {
    e.preventDefault();
    if (!job.trim() || savingGeneral) return;
    setSavingGeneral(true);
    try {
      const patch: UpdateBotPayload = {
        name: name.trim() || bot.name,
        emoji,
        job: job.trim(),
        provider,
        model: model.trim() || null,
        permission,
        workspace: workspace.trim() || undefined,
        skills: selectedSkills,
      };
      await crewStore.updateBot(bot.id, patch);
    } finally {
      setSavingGeneral(false);
    }
  };

  const handleSaveMemory = async () => {
    if (savingMemory) return;
    setSavingMemory(true);
    try {
      await api.saveBotMemory(bot.id, memoryText);
      setSavedMemoryText(memoryText);
      crewStore.pushToast("Saved MEMORY.md", "success");
    } catch (err) {
      crewStore.handleError(err, "Failed to save memory");
    } finally {
      setSavingMemory(false);
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    const ok = await crewStore.deleteBot(bot.id);
    setDeleting(false);
    if (ok) {
      onDeleted(bot.id);
      onClose();
    }
  };

  const memoryDirty = memoryText !== savedMemoryText;

  return (
    <Drawer
      open={Boolean(bot)}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <BotAvatar icon={bot.emoji} name={bot.name} provider={bot.provider} size="sm" />
          <span>{bot.name}</span>
          <span className="text-xs font-mono font-normal text-fg-muted">@{bot.handle}</span>
        </div>
      }
      subtitle={bot.job}
    >
      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Bot settings tabs"
        className="flex gap-1 px-5 pt-2 border-b border-border-subtle shrink-0"
      >
        {(
          [
            { id: "general", label: "General" },
            { id: "memory", label: "Memory" },
            { id: "runs", label: "Runs" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 py-2 text-xs font-medium border-b-2 -mb-px transition-colors ${
              tab === t.id
                ? "border-accent text-fg"
                : "border-transparent text-fg-muted hover:text-fg"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* General tab */}
      {tab === "general" && (
        <form onSubmit={handleSaveGeneral} className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="eb-name" className="block text-xs font-medium text-fg-secondary mb-1">
                Name
              </label>
              <input
                id="eb-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-app border border-border-default text-sm text-fg"
              />
            </div>

            <div>
              <label
                htmlFor="eb-handle"
                className="block text-xs font-medium text-fg-secondary mb-1"
              >
                Handle <span className="text-fg-muted font-normal">(read-only)</span>
              </label>
              <input
                id="eb-handle"
                type="text"
                value={`@${bot.handle}`}
                readOnly
                disabled
                className="w-full px-3 py-1.5 rounded-lg bg-elevated border border-border-subtle text-sm font-mono text-fg-muted cursor-not-allowed"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-fg-secondary mb-1.5">Icon</span>
            <div className="grid grid-cols-6 gap-1.5">
              {BOT_ICON_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setEmoji(opt.id)}
                  title={opt.label}
                  aria-label={`Select icon ${opt.label}`}
                  aria-pressed={emoji === opt.id}
                  className={`h-8 rounded-lg flex items-center justify-center transition-colors ${
                    emoji === opt.id
                      ? "bg-accent text-accent-fg"
                      : "bg-elevated/70 hover:bg-hover text-fg-secondary hover:text-fg border border-border-subtle"
                  }`}
                >
                  <BotGlyph icon={opt.id} className="w-4 h-4" />
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="eb-job" className="block text-xs font-medium text-fg-secondary mb-1">
              Job
            </label>
            <textarea
              id="eb-job"
              required
              rows={3}
              value={job}
              onChange={(e) => setJob(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-app border border-border-default text-sm text-fg resize-y"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-fg-secondary mb-1.5">Provider</span>
            <div className="grid grid-cols-2 gap-2">
              {providers.map((p) => {
                const selectable = p.installed || p.id === "mock" || p.id === bot.provider;
                const selected = provider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={!selectable}
                    onClick={() => setProvider(p.id)}
                    className={`p-2 rounded-lg border text-left transition-colors ${
                      selected
                        ? "bg-accent-soft/70 border-accent"
                        : selectable
                          ? "bg-elevated/50 border-border-subtle hover:bg-hover"
                          : "bg-elevated/25 border-border-subtle opacity-45 cursor-not-allowed"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-medium text-fg">{p.label}</span>
                      <ProviderBadge provider={p.id} compact />
                    </div>
                    <div className="text-[11px] text-fg-muted mt-0.5 truncate font-mono">
                      {p.installed ? p.version ?? "installed" : "Not installed"}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="eb-model"
                className="block text-xs font-medium text-fg-secondary mb-1"
              >
                Model
              </label>
              <input
                id="eb-model"
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Default CLI model"
                className="w-full px-3 py-1.5 rounded-lg bg-app border border-border-default text-sm font-mono text-fg placeholder:text-fg-muted"
              />
            </div>

            <div>
              <label
                htmlFor="eb-workspace"
                className="block text-xs font-medium text-fg-secondary mb-1"
              >
                Workspace dir
              </label>
              <input
                id="eb-workspace"
                type="text"
                value={workspace}
                onChange={(e) => setWorkspace(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-app border border-border-default text-sm font-mono text-fg"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-fg-secondary mb-1.5">Permission</span>
            <div className="grid grid-cols-3 gap-2">
              {PERMISSION_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPermission(opt.id)}
                  className={`p-2 rounded-lg border text-left transition-colors ${
                    permission === opt.id
                      ? opt.id === "full"
                        ? "bg-warning-soft border-warning-border"
                        : "bg-accent-soft/70 border-accent"
                      : "bg-elevated/50 border-border-subtle hover:bg-hover"
                  }`}
                >
                  <div className="text-xs font-medium text-fg">{opt.label}</div>
                  <div className="text-[11px] text-fg-muted mt-0.5">{opt.desc}</div>
                </button>
              ))}
            </div>

            {permission === "full" && (
              <div className="mt-2 flex items-start gap-2 px-3 py-2 rounded-lg bg-warning-soft border border-warning-border text-xs text-warning-text">
                <AlertIcon className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Full permission runs the CLI without sandbox or approval prompts.
                </span>
              </div>
            )}
          </div>

          {skills.length > 0 && (
            <div>
              <span className="block text-xs font-medium text-fg-secondary mb-1.5">Skills</span>
              <div className="grid grid-cols-2 gap-1.5">
                {skills.map((skill) => {
                  const checked = selectedSkills.includes(skill.name);
                  return (
                    <label
                      key={skill.name}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer text-xs ${
                        checked
                          ? "bg-elevated border-border-default text-fg"
                          : "bg-app/50 border-border-subtle text-fg-secondary"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSkill(skill.name)}
                        className="accent-indigo-500"
                      />
                      <span className="font-mono truncate">/{skill.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingGeneral || !job.trim()}
              className="px-4 py-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-40 text-accent-fg text-sm font-medium transition-colors"
            >
              {savingGeneral ? "Saving…" : "Save changes"}
            </button>
          </div>

          {/* Danger zone with inline confirm */}
          <div className="pt-4 border-t border-border-subtle">
            {!confirmDelete ? (
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-danger-text">Delete bot</div>
                  <div className="text-[11px] text-fg-muted">
                    Removes @{bot.handle}, its DM thread, and its routines.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-danger-border text-danger-text hover:bg-danger-soft text-xs font-medium transition-colors"
                >
                  <TrashIcon className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            ) : (
              <div className="p-3 rounded-lg bg-danger-soft border border-danger-border space-y-2.5">
                <p className="text-xs text-danger-text m-0">
                  Permanently delete <strong>@{bot.handle}</strong> and its DM history? This can’t
                  be undone.
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2.5 py-1 rounded-md text-xs text-fg-secondary hover:bg-hover"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleDelete}
                    className="px-3 py-1 rounded-md bg-danger text-white text-xs font-medium disabled:opacity-50"
                  >
                    {deleting ? "Deleting…" : "Confirm delete"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </form>
      )}

      {/* Memory tab */}
      {tab === "memory" && (
        <div className="flex-1 flex flex-col p-5 gap-3 min-h-0">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-medium text-fg">MEMORY.md</div>
              {memoryPath && (
                <div className="text-[11px] font-mono text-fg-muted truncate" title={memoryPath}>
                  {memoryPath}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleSaveMemory}
              disabled={savingMemory || loadingMemory || !memoryDirty}
              className="px-3.5 py-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-40 text-accent-fg text-xs font-medium transition-colors shrink-0"
            >
              {savingMemory ? "Saving…" : memoryDirty ? "Save" : "Saved"}
            </button>
          </div>

          {loadingMemory ? (
            <div className="flex-1 flex items-center justify-center text-xs text-fg-muted">
              Loading memory…
            </div>
          ) : (
            <textarea
              aria-label="MEMORY.md editor"
              value={memoryText}
              onChange={(e) => setMemoryText(e.target.value)}
              placeholder="# Memory&#10;&#10;Durable facts injected into every run…"
              className="flex-1 w-full p-3 rounded-lg bg-code-bg border border-border-default font-mono text-xs leading-relaxed text-fg resize-none"
            />
          )}
        </div>
      )}

      {/* Runs tab */}
      {tab === "runs" && (
        <div className="flex-1 overflow-y-auto p-5">
          {loadingRuns ? (
            <div className="py-10 text-center text-xs text-fg-muted">Loading runs…</div>
          ) : runs.length === 0 ? (
            <div className="py-10 text-center text-xs text-fg-muted">
              No runs recorded for @{bot.handle} yet.
            </div>
          ) : (
            <div className="space-y-2">
              {runs.map((run) => {
                const statusBadge =
                  run.status === "succeeded"
                    ? "bg-success-soft text-success-text"
                    : run.status === "failed"
                      ? "bg-danger-soft text-danger-text"
                      : run.status === "running" || run.status === "queued"
                        ? "bg-accent-soft text-accent-text"
                        : "bg-elevated text-fg-muted";

                return (
                  <div
                    key={run.id}
                    className="p-3 rounded-lg bg-elevated/55 border border-border-subtle space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[11px] font-medium capitalize ${statusBadge}`}
                        >
                          {run.status}
                        </span>
                        <span className="text-xs text-fg-muted">
                          {formatRelativeTime(run.startedAt)}
                        </span>
                        <span className="text-xs text-fg-muted">·</span>
                        <span className="text-xs font-mono text-fg-muted">
                          {formatDuration(run.startedAt, run.endedAt)}
                        </span>
                      </div>
                      <span className="text-xs font-mono text-fg-secondary">
                        {formatCost(run.costUsd)}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-[11px] text-fg-muted font-mono">
                      <span>in: {formatTokens(run.inputTokens)}</span>
                      <span>out: {formatTokens(run.outputTokens)}</span>
                      <span className="truncate ml-auto">{run.id.slice(0, 8)}</span>
                    </div>

                    {run.error && (
                      <div className="text-xs text-danger-text bg-danger-soft border border-danger-border rounded px-2.5 py-1.5 break-words">
                        {run.error}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
