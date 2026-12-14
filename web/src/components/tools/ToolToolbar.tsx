import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Check, ChevronDown, Folder, FolderOpen } from "lucide-react";
import { useCrewStore } from "../../store";
import type { Bot } from "../../types";
import { Orb, botHue } from "../Orb";
import { Button, Input, Popover, Tooltip, cn } from "../ui";

export function formatShortPath(p: string): string {
  if (!p) return "Select workspace";
  const parts = p.split(/[/\\]/).filter(Boolean);
  if (parts.length <= 2) return p;
  return `…/${parts.slice(-2).join("/")}`;
}

export function pathBasename(p: string): string {
  if (!p) return "workspace";
  const parts = p.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

export interface WorkspacePickerProps {
  cwd: string;
  onCwdChange?: (nextCwd: string) => void;
  /** Optional display path if terminal cwd diverged via `cd`, while keeping `cwd` for selection highlight */
  displayPath?: string;
}

interface WorkspaceGroup {
  workspace: string;
  bots: Bot[];
}

export function WorkspacePicker({ cwd, onCwdChange, displayPath }: WorkspacePickerProps) {
  const { bots } = useCrewStore();
  const [open, setOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [customInput, setCustomInput] = useState(cwd);

  const effectiveDisplay = displayPath || cwd;

  useEffect(() => {
    if (open) {
      setCustomInput(effectiveDisplay);
    } else {
      setCustomOpen(false);
    }
  }, [open, effectiveDisplay]);

  const groups = useMemo<WorkspaceGroup[]>(() => {
    const map = new Map<string, Bot[]>();
    for (const bot of bots) {
      if (!bot.workspace) continue;
      const list = map.get(bot.workspace) ?? [];
      list.push(bot);
      map.set(bot.workspace, list);
    }
    return Array.from(map.entries()).map(([workspace, groupBots]) => ({
      workspace,
      bots: groupBots,
    }));
  }, [bots]);

  const activeGroup = groups.find((g) => g.workspace === cwd || g.workspace === effectiveDisplay);
  const primaryBot = activeGroup?.bots[0];

  const handleSelect = (next: string, close: () => void) => {
    const trimmed = next.trim();
    if (!trimmed) return;
    onCwdChange?.(trimmed);
    close();
  };

  const handleCustomSubmit = (e: FormEvent, close: () => void) => {
    e.preventDefault();
    handleSelect(customInput, close);
  };

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      side="bottom"
      align="start"
      sideOffset={4}
      aria-label="Select workspace directory"
      className="w-[310px] py-1"
      trigger={
        <Tooltip content={effectiveDisplay || "Choose workspace directory"} side="bottom">
          <button
            type="button"
            className={cn(
              "h-6 max-w-[200px] px-1.5 rounded-[5px] inline-flex items-center gap-1.5",
              "text-[11.5px] font-mono text-secondary hover:text-primary hover:bg-hover",
              "border border-transparent hover:border-subtle transition-colors duration-[90ms] cursor-pointer shrink-0",
              open && "bg-hover text-primary border-subtle",
            )}
          >
            {primaryBot ? (
              <Orb seed={primaryBot.handle} hue={botHue(primaryBot)} size={13} />
            ) : (
              <Folder size={13} strokeWidth={1.75} className="text-muted shrink-0" />
            )}
            <span className="truncate">{pathBasename(effectiveDisplay)}</span>
            <ChevronDown size={12} strokeWidth={1.75} className="text-muted shrink-0" />
          </button>
        </Tooltip>
      }
    >
      {({ close }) => (
        <div className="flex flex-col">
          <div className="px-2.5 pt-1.5 pb-1 text-meta text-muted select-none">
            Bot workspaces
          </div>

          {groups.length === 0 ? (
            <div className="px-3 py-2 text-ui-sm text-muted">No bot workspaces configured.</div>
          ) : (
            <div className="max-h-[220px] overflow-y-auto px-1 space-y-0.5">
              {groups.map((group) => {
                const isSelected = group.workspace === cwd;
                const lead = group.bots[0];
                const botNames = group.bots.map((b) => b.name).join(", ");
                return (
                  <button
                    key={group.workspace}
                    type="button"
                    onClick={() => handleSelect(group.workspace, close)}
                    className={cn(
                      "w-full px-2 py-1.5 rounded-[5px] flex items-center justify-between gap-2 text-left",
                      "transition-colors duration-[90ms] cursor-pointer",
                      isSelected ? "bg-active text-primary" : "text-secondary hover:bg-hover hover:text-primary",
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <div className="flex items-center -space-x-1 shrink-0">
                        {group.bots.slice(0, 3).map((b) => (
                          <Orb
                            key={b.id}
                            seed={b.handle}
                            hue={botHue(b)}
                            size={15}
                            className="ring-1 ring-surface rounded-full"
                          />
                        ))}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[12px] font-medium text-primary truncate leading-tight">
                          {group.bots.length === 1 ? lead.name : botNames}
                        </div>
                        <div className="text-[11px] font-mono text-muted truncate leading-tight mt-0.5">
                          {formatShortPath(group.workspace)}
                        </div>
                      </div>
                    </div>
                    {isSelected && <Check size={13} strokeWidth={2} className="text-primary shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}

          <div className="my-1 h-px bg-subtle" />

          {!customOpen ? (
            <div className="px-1 pb-0.5">
              <button
                type="button"
                onClick={() => setCustomOpen(true)}
                className="w-full px-2 py-1.5 rounded-[5px] flex items-center gap-2 text-[12px] text-secondary hover:bg-hover hover:text-primary transition-colors duration-[90ms] cursor-pointer"
              >
                <FolderOpen size={14} strokeWidth={1.75} className="text-muted shrink-0" />
                <span>Custom path…</span>
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => handleCustomSubmit(e, close)} className="px-2.5 py-1.5 space-y-2">
              <Input
                size="sm"
                mono
                autoFocus
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                placeholder="/path/to/repo"
                aria-label="Custom workspace path"
              />
              <div className="flex items-center justify-end gap-1.5">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setCustomOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  type="submit"
                  disabled={!customInput.trim()}
                >
                  Open path
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </Popover>
  );
}

export interface ToolToolbarProps {
  cwd: string;
  onCwdChange?: (nextCwd: string) => void;
  displayPath?: string;
  left?: ReactNode;
  right?: ReactNode;
  className?: string;
}

export function ToolToolbar({
  cwd,
  onCwdChange,
  displayPath,
  left,
  right,
  className,
}: ToolToolbarProps) {
  return (
    <div
      className={cn(
        "h-8 px-2.5 border-b border-subtle bg-sidebar/50 flex items-center justify-between gap-2 shrink-0 select-none",
        className,
      )}
    >
      <div className="flex items-center gap-1.5 min-w-0 flex-1">
        <WorkspacePicker cwd={cwd} onCwdChange={onCwdChange} displayPath={displayPath} />
        {left && (
          <>
            <span className="w-px h-3.5 bg-subtle shrink-0" aria-hidden="true" />
            <div className="flex items-center gap-1.5 min-w-0 flex-1">{left}</div>
          </>
        )}
      </div>

      {right && <div className="flex items-center gap-1.5 shrink-0">{right}</div>}
    </div>
  );
}
