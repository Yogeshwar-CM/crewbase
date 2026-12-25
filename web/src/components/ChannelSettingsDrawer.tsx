import { useEffect, useState, type FormEvent } from "react";
import { crewStore } from "../store";
import type { Bot, Thread } from "../types";
import { TrashIcon } from "./Icons";
import { Drawer } from "./Modal";
import { BotAvatar } from "./BotAvatar";
import { ProviderBadge } from "./ProviderBadge";

interface ChannelSettingsDrawerProps {
  thread: Thread | null;
  open?: boolean;
  bots: Bot[];
  onClose: () => void;
  onDeleted: (threadId: string) => void;
}

export function ChannelSettingsDrawer({
  thread,
  open,
  bots,
  onClose,
  onDeleted,
}: ChannelSettingsDrawerProps) {
  const [name, setName] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!thread) return;
    setName(thread.name);
    setSelectedIds(thread.botIds);
    setConfirmDelete(false);
    setDeleting(false);
  }, [thread?.id, thread?.name, thread?.botIds]);

  if (!thread || thread.kind !== "channel") return null;

  const toggleBot = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || selectedIds.length === 0 || saving) return;
    setSaving(true);
    try {
      await crewStore.updateChannel(thread.id, {
        name: name.trim(),
        botIds: selectedIds,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    const ok = await crewStore.deleteChannel(thread.id);
    setDeleting(false);
    if (ok) {
      onDeleted(thread.id);
      onClose();
    }
  };

  return (
    <Drawer
      open={open ?? Boolean(thread)}
      onClose={onClose}
      title={`#${thread.name}`}
      subtitle="Manage channel name and member bots."
    >
      <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 space-y-5">
        <div>
          <label htmlFor="cs-name" className="block text-xs font-medium text-fg-secondary mb-1">
            Channel name
          </label>
          <div className="flex items-center rounded-lg bg-app border border-border-default focus-within:ring-2 focus-within:ring-accent">
            <span className="pl-3 text-sm text-fg-muted select-none">#</span>
            <input
              id="cs-name"
              type="text"
              required
              value={name}
              onChange={(e) =>
                setName(e.target.value.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, ""))
              }
              className="w-full px-1.5 py-1.5 bg-transparent text-sm font-mono text-fg focus:outline-none"
            />
          </div>
        </div>

        <div>
          <span className="block text-xs font-medium text-fg-secondary mb-1.5">
            Channel members ({selectedIds.length})
          </span>
          <div className="space-y-1.5">
            {bots.map((bot) => {
              const checked = selectedIds.includes(bot.id);
              return (
                <label
                  key={bot.id}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border cursor-pointer transition-colors ${
                    checked
                      ? "bg-elevated border-border-default"
                      : "bg-app/50 border-border-subtle hover:bg-hover"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleBot(bot.id)}
                    className="accent-zinc-300"
                  />
                  <BotAvatar icon={bot.emoji} name={bot.name} provider={bot.provider} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-fg truncate">{bot.name}</div>
                    <div className="text-[11px] font-mono text-fg-muted">@{bot.handle}</div>
                  </div>
                  <ProviderBadge provider={bot.provider} compact />
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!name.trim() || selectedIds.length === 0 || saving}
            className="px-4 py-1.5 rounded-lg btn-plate bg-accent hover:bg-accent-hover disabled:opacity-40 text-accent-fg text-sm font-medium transition-colors"
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>

        <div className="pt-4 border-t border-border-subtle">
          {!confirmDelete ? (
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-danger-text">Delete channel</div>
                <div className="text-[11px] text-fg-muted">
                  Deletes #{thread.name} and its messages.
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-danger-border text-danger-text hover:bg-danger-soft text-xs font-medium"
              >
                <TrashIcon className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
          ) : (
            <div className="p-3 rounded-lg bg-danger-soft border border-danger-border space-y-2.5">
              <p className="text-xs text-danger-text m-0">
                Permanently delete <strong>#{thread.name}</strong> and all its messages?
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
    </Drawer>
  );
}
