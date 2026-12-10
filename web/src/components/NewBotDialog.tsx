import { useEffect, useState, type FormEvent } from "react";
import type {
  CreateBotPayload,
  PermissionLevel,
  ProviderId,
  ProviderInfo,
  Skill,
} from "../types";
import { sanitizeHandle } from "../utils";
import { BOT_ICON_OPTIONS, BotGlyph } from "./BotAvatar";
import { AlertIcon } from "./Icons";
import { Modal } from "./Modal";
import { ProviderBadge } from "./ProviderBadge";

interface NewBotDialogProps {
  open: boolean;
  onClose: () => void;
  providers: ProviderInfo[];
  skills: Skill[];
  onCreate: (payload: CreateBotPayload) => Promise<void>;
}

const PERMISSION_OPTIONS: {
  id: PermissionLevel;
  label: string;
  desc: string;
}[] = [
  { id: "read-only", label: "Read-only", desc: "Inspect files and plan; no writes" },
  { id: "workspace", label: "Workspace", desc: "Read & edit inside workspace (default)" },
  { id: "full", label: "Full", desc: "Unrestricted CLI execution" },
];

export function NewBotDialog({
  open,
  onClose,
  providers,
  skills,
  onCreate,
}: NewBotDialogProps) {
  const defaultProvider: ProviderId =
    providers.find((p) => p.id !== "mock" && p.installed)?.id ?? "mock";

  const [handle, setHandle] = useState("");
  const [handleTouched, setHandleTouched] = useState(false);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState<string>("terminal");
  const [job, setJob] = useState("");
  const [provider, setProvider] = useState<ProviderId>(defaultProvider);
  const [model, setModel] = useState("");
  const [permission, setPermission] = useState<PermissionLevel>("workspace");
  const [workspace, setWorkspace] = useState("");
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setHandle("");
    setHandleTouched(false);
    setName("");
    setEmoji("terminal");
    setJob("");
    setProvider(providers.find((p) => p.id !== "mock" && p.installed)?.id ?? "mock");
    setModel("");
    setPermission("workspace");
    setWorkspace("");
    setSelectedSkills(skills.map((s) => s.name));
    setSubmitting(false);
  }, [open, providers, skills]);

  const toggleSkill = (skillName: string) => {
    setSelectedSkills((prev) =>
      prev.includes(skillName) ? prev.filter((s) => s !== skillName) : [...prev, skillName],
    );
  };

  const handleNameChange = (val: string) => {
    setName(val);
    if (!handleTouched) {
      setHandle(sanitizeHandle(val));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!handle.trim() || !job.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onCreate({
        handle: handle.trim().toLowerCase(),
        name: name.trim() || undefined,
        emoji,
        job: job.trim(),
        provider,
        model: model.trim() || null,
        permission,
        workspace: workspace.trim() || null,
        skills: selectedSkills,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New bot"
      subtitle="Give your teammate a role, memory, and agent CLI."
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="p-5 space-y-5">
        {/* Identity */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="nb-name" className="block text-xs font-medium text-fg-secondary mb-1">
              Name
            </label>
            <input
              id="nb-name"
              type="text"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Scout"
              autoFocus
              className="w-full px-3 py-1.5 rounded-lg bg-app border border-border-default text-sm text-fg placeholder:text-fg-muted"
            />
          </div>

          <div>
            <label htmlFor="nb-handle" className="block text-xs font-medium text-fg-secondary mb-1">
              Handle <span className="text-danger">*</span>
            </label>
            <div className="flex items-center rounded-lg bg-app border border-border-default focus-within:ring-2 focus-within:ring-accent">
              <span className="pl-3 text-sm text-fg-muted select-none">@</span>
              <input
                id="nb-handle"
                type="text"
                required
                value={handle}
                onChange={(e) => {
                  setHandleTouched(true);
                  setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
                }}
                placeholder="scout"
                maxLength={32}
                pattern="[a-z0-9][a-z0-9-]{0,31}"
                className="w-full px-1.5 py-1.5 bg-transparent text-sm font-mono text-fg placeholder:text-fg-muted focus:outline-none"
              />
            </div>
            <p className="text-[11px] text-fg-muted mt-1 mb-0">
              Lowercase letters, digits, dashes. Used for @mentions.
            </p>
          </div>
        </div>

        {/* Icon picker */}
        <div>
          <span className="block text-xs font-medium text-fg-secondary mb-1.5">Icon</span>
          <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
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

        {/* Job */}
        <div>
          <label htmlFor="nb-job" className="block text-xs font-medium text-fg-secondary mb-1">
            Job <span className="text-danger">*</span>
          </label>
          <textarea
            id="nb-job"
            required
            rows={3}
            value={job}
            onChange={(e) => setJob(e.target.value)}
            placeholder="Watches my GitHub repos, reviews PRs for regressions, and posts a daily summary."
            className="w-full px-3 py-2 rounded-lg bg-app border border-border-default text-sm text-fg placeholder:text-fg-muted resize-y"
          />
        </div>

        {/* Provider */}
        <div>
          <span className="block text-xs font-medium text-fg-secondary mb-1.5">Provider</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {providers.map((p) => {
              const selectable = p.installed || p.id === "mock";
              const selected = provider === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={!selectable}
                  onClick={() => setProvider(p.id)}
                  className={`flex items-start justify-between gap-2 p-2.5 rounded-lg border text-left transition-colors ${
                    selected
                      ? "bg-accent-soft/70 border-accent"
                      : selectable
                        ? "bg-elevated/50 border-border-subtle hover:bg-hover"
                        : "bg-elevated/25 border-border-subtle opacity-45 cursor-not-allowed"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-fg">{p.label}</span>
                      <ProviderBadge provider={p.id} compact />
                    </div>
                    <div className="text-[11px] text-fg-muted mt-0.5 truncate font-mono">
                      {p.installed ? p.version ?? "installed" : `Not installed · ${p.hint}`}
                    </div>
                  </div>
                  <span
                    className={`mt-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded shrink-0 ${
                      p.installed
                        ? "bg-success-soft text-success-text"
                        : "bg-elevated text-fg-muted"
                    }`}
                  >
                    {p.installed ? "Installed" : "Missing"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Model & Workspace */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="nb-model" className="block text-xs font-medium text-fg-secondary mb-1">
              Model <span className="text-fg-muted font-normal">(optional)</span>
            </label>
            <input
              id="nb-model"
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="Default CLI model"
              className="w-full px-3 py-1.5 rounded-lg bg-app border border-border-default text-sm font-mono text-fg placeholder:text-fg-muted"
            />
          </div>

          <div>
            <label
              htmlFor="nb-workspace"
              className="block text-xs font-medium text-fg-secondary mb-1"
            >
              Workspace directory <span className="text-fg-muted font-normal">(optional)</span>
            </label>
            <input
              id="nb-workspace"
              type="text"
              value={workspace}
              onChange={(e) => setWorkspace(e.target.value)}
              placeholder={`~/.crewbase/bots/${handle || "handle"}/workspace`}
              className="w-full px-3 py-1.5 rounded-lg bg-app border border-border-default text-sm font-mono text-fg placeholder:text-fg-muted"
            />
          </div>
        </div>

        {/* Permission */}
        <div>
          <span className="block text-xs font-medium text-fg-secondary mb-1.5">Permission</span>
          <div className="grid grid-cols-3 gap-2">
            {PERMISSION_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPermission(opt.id)}
                className={`p-2.5 rounded-lg border text-left transition-colors ${
                  permission === opt.id
                    ? opt.id === "full"
                      ? "bg-warning-soft border-warning-border"
                      : "bg-accent-soft/70 border-accent"
                    : "bg-elevated/50 border-border-subtle hover:bg-hover"
                }`}
              >
                <div className="text-xs font-medium text-fg">{opt.label}</div>
                <div className="text-[11px] text-fg-muted mt-0.5 leading-snug">{opt.desc}</div>
              </button>
            ))}
          </div>

          {permission === "full" && (
            <div className="mt-2 flex items-start gap-2 px-3 py-2 rounded-lg bg-warning-soft border border-warning-border text-xs text-warning-text">
              <AlertIcon className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>Full permission</strong> bypasses CLI approval prompts and sandbox limits.
                Only enable this for trusted prompts and isolated workspaces.
              </span>
            </div>
          )}
        </div>

        {/* Skills */}
        {skills.length > 0 && (
          <div>
            <span className="block text-xs font-medium text-fg-secondary mb-1.5">Skills</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto pr-1">
              {skills.map((skill) => {
                const checked = selectedSkills.includes(skill.name);
                return (
                  <label
                    key={skill.name}
                    className={`flex items-start gap-2 px-2.5 py-2 rounded-lg border cursor-pointer transition-colors ${
                      checked
                        ? "bg-elevated border-border-default"
                        : "bg-app/50 border-border-subtle hover:bg-hover"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSkill(skill.name)}
                      className="mt-0.5 accent-indigo-500"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-mono font-medium text-fg">/{skill.name}</div>
                      {skill.description && (
                        <div className="text-[11px] text-fg-muted truncate">
                          {skill.description}
                        </div>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 pt-3 border-t border-border-subtle">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg text-sm text-fg-secondary hover:text-fg hover:bg-hover transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!handle.trim() || !job.trim() || submitting}
            className="px-4 py-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-40 text-accent-fg text-sm font-medium transition-colors"
          >
            {submitting ? "Creating…" : "Create bot"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
