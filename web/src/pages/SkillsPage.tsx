import { useEffect, useState, type FormEvent } from "react";
import { MenuIcon, PlusIcon, TrashIcon } from "../components/Icons";
import { crewStore } from "../store";
import type { Skill } from "../types";

interface SkillsPageProps {
  skills: Skill[];
  onOpenMobileSidebar: () => void;
}

export function SkillsPage({ skills, onOpenMobileSidebar }: SkillsPageProps) {
  const [selectedName, setSelectedName] = useState<string | null>(skills[0]?.name ?? null);
  const [creating, setCreating] = useState(false);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const selectedSkill = creating ? null : skills.find((s) => s.name === selectedName) ?? null;

  useEffect(() => {
    if (creating) return;
    if (!selectedSkill && skills.length > 0) {
      setSelectedName(skills[0].name);
      return;
    }
    if (selectedSkill) {
      setName(selectedSkill.name);
      setDescription(selectedSkill.description);
      setBody(selectedSkill.body);
      setConfirmDelete(false);
    }
  }, [selectedSkill, skills, creating]);

  const startCreate = () => {
    setCreating(true);
    setSelectedName(null);
    setName("");
    setDescription("");
    setBody("");
    setConfirmDelete(false);
  };

  const selectSkill = (skill: Skill) => {
    setCreating(false);
    setSelectedName(skill.name);
    setName(skill.name);
    setDescription(skill.description);
    setBody(skill.body);
    setConfirmDelete(false);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim().toLowerCase();
    if (!cleanName || !body.trim() || saving) return;
    setSaving(true);
    try {
      const saved = await crewStore.saveSkill(cleanName, description.trim(), body);
      if (saved) {
        setCreating(false);
        setSelectedName(saved.name);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedSkill || deleting) return;
    setDeleting(true);
    const ok = await crewStore.deleteSkill(selectedSkill.name);
    setDeleting(false);
    if (ok) {
      setConfirmDelete(false);
      const remaining = skills.filter((s) => s.name !== selectedSkill.name);
      setSelectedName(remaining[0]?.name ?? null);
    }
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
          <h1 className="page-title plate text-fg m-0" data-t="Skills">Skills</h1>
          <span className="text-xs text-fg-muted hidden sm:inline">
            Reusable SKILL.md playbooks invoked with /skill-name
          </span>
        </div>

        <button
          type="button"
          onClick={startCreate}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg btn-plate bg-accent hover:bg-accent-hover text-accent-fg text-xs font-medium transition-colors"
        >
          <PlusIcon className="w-3.5 h-3.5" />
          <span>New skill</span>
        </button>
      </header>

      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        {/* Skill list */}
        <div className="md:w-72 shrink-0 border-b md:border-b-0 md:border-r border-border-subtle overflow-y-auto p-3 space-y-1 max-h-56 md:max-h-none">
          {skills.length === 0 ? (
            <div className="p-4 text-center text-xs text-fg-muted">
              No skills yet. Click “New skill” to add one.
            </div>
          ) : (
            skills.map((skill) => {
              const active = !creating && selectedName === skill.name;
              return (
                <button
                  key={skill.name}
                  type="button"
                  onClick={() => selectSkill(skill)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors ${
                    active
                      ? "bg-active text-fg"
                      : "text-fg-secondary hover:bg-hover hover:text-fg"
                  }`}
                >
                  <div className="font-mono text-xs font-semibold text-fg">/{skill.name}</div>
                  {skill.description && (
                    <div className="text-[11.5px] text-fg-muted mt-0.5 line-clamp-2">
                      {skill.description}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Skill editor */}
        <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-5">
          {creating || selectedSkill ? (
            <form
              onSubmit={handleSave}
              className="max-w-3xl w-full flex-1 flex flex-col gap-4 min-h-0"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-fg m-0">
                  {creating ? "Create skill" : `Edit /${selectedSkill?.name}`}
                </h2>
                <div className="flex items-center gap-2">
                  {!creating && selectedSkill && !confirmDelete && (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-danger-border text-danger-text hover:bg-danger-soft text-xs font-medium"
                    >
                      <TrashIcon className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={saving || !name.trim() || !body.trim()}
                    className="px-4 py-1.5 rounded-lg btn-plate bg-accent hover:bg-accent-hover disabled:opacity-40 text-accent-fg text-xs font-medium"
                  >
                    {saving ? "Saving…" : creating ? "Create skill" : "Save skill"}
                  </button>
                </div>
              </div>

              {confirmDelete && selectedSkill && (
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-danger-soft border border-danger-border text-xs text-danger-text">
                  <span>
                    Delete <strong>/{selectedSkill.name}</strong> permanently?
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-2.5 py-1 rounded text-fg-secondary hover:bg-hover"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleDelete()}
                      className="px-3 py-1 rounded bg-danger text-white font-medium disabled:opacity-50"
                    >
                      {deleting ? "Deleting…" : "Confirm delete"}
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="sk-name"
                    className="block text-xs font-medium text-fg-secondary mb-1"
                  >
                    Name
                  </label>
                  <div className="flex items-center rounded-lg bg-app border border-border-default focus-within:ring-2 focus-within:ring-accent">
                    <span className="pl-3 text-sm text-fg-muted select-none">/</span>
                    <input
                      id="sk-name"
                      type="text"
                      required
                      disabled={!creating}
                      value={name}
                      onChange={(e) =>
                        setName(
                          e.target.value.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, ""),
                        )
                      }
                      placeholder="code-review"
                      className="w-full px-1.5 py-1.5 bg-transparent text-sm font-mono text-fg placeholder:text-fg-muted focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="sk-desc"
                    className="block text-xs font-medium text-fg-secondary mb-1"
                  >
                    Description
                  </label>
                  <input
                    id="sk-desc"
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Review a diff or PR for bugs and edge cases"
                    className="w-full px-3 py-1.5 rounded-lg bg-app border border-border-default text-sm text-fg placeholder:text-fg-muted"
                  />
                </div>
              </div>

              <div className="flex-1 flex flex-col min-h-[260px]">
                <label
                  htmlFor="sk-body"
                  className="block text-xs font-medium text-fg-secondary mb-1"
                >
                  Markdown instructions
                </label>
                <textarea
                  id="sk-body"
                  required
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write the step-by-step instructions expanded when this skill is invoked…"
                  className="flex-1 w-full p-3.5 rounded-lg bg-code-bg border border-border-default font-mono text-xs leading-relaxed text-fg placeholder:text-fg-muted resize-y min-h-[240px]"
                />
              </div>
            </form>
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-fg-muted">
              Select a skill or create a new one.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
