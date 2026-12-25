import { useEffect, useState, type FormEvent } from "react";
import type { Bot } from "../types";
import { Modal } from "./Modal";
import { BotAvatar } from "./BotAvatar";
import { ProviderBadge } from "./ProviderBadge";

interface NewChannelDialogProps {
  open: boolean;
  onClose: () => void;
  bots: Bot[];
  onCreate: (name: string, botIds: string[]) => Promise<void>;
}

export function NewChannelDialog({ open, onClose, bots, onCreate }: NewChannelDialogProps) {
  const [name, setName] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName("");
    setSelectedIds(bots.map((b) => b.id));
    setSubmitting(false);
  }, [open, bots]);

  const toggleBot = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || selectedIds.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      await onCreate(name.trim(), selectedIds);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New channel"
      subtitle="Group multiple bots together. Mention them with @handle — they can hand off work to each other."
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div>
          <label htmlFor="nc-name" className="block text-xs font-medium text-fg-secondary mb-1">
            Channel name
          </label>
          <div className="flex items-center rounded-lg bg-app border border-border-default focus-within:ring-2 focus-within:ring-accent">
            <span className="pl-3 text-sm text-fg-muted select-none">#</span>
            <input
              id="nc-name"
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) =>
                setName(e.target.value.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, ""))
              }
              placeholder="launch"
              maxLength={48}
              className="w-full px-1.5 py-1.5 bg-transparent text-sm font-mono text-fg placeholder:text-fg-muted focus:outline-none"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-medium text-fg-secondary">Members</span>
            <span className="text-[11px] text-fg-muted">{selectedIds.length} selected</span>
          </div>
          {bots.length === 0 ? (
            <p className="text-xs text-fg-muted">Create at least one bot first.</p>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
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
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-border-subtle">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg text-sm text-fg-secondary hover:text-fg hover:bg-hover"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name.trim() || selectedIds.length === 0 || submitting}
            className="px-4 py-1.5 rounded-lg btn-plate bg-accent hover:bg-accent-hover disabled:opacity-40 text-accent-fg text-sm font-medium transition-colors"
          >
            {submitting ? "Creating…" : "Create channel"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
