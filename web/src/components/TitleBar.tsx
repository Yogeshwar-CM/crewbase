import { useState, type FormEvent } from "react";
import {
  Activity,
  BookOpen,
  ChevronRight,
  Clock,
  Columns2,
  FolderTree,
  GitCompareArrows,
  GitPullRequest,
  Hash,
  LayoutGrid,
  Library,
  MessageSquare,
  PanelLeft,
  PanelRight,
  Plus,
  RotateCcw,
  Rows2,
  Search,
  Settings,
  Square,
  Terminal,
  Trash2,
} from "lucide-react";
import type { BuiltinPresetId, LeafNode, SavedLayoutPreset } from "../layout";
import { formatSessionTitle } from "../store";
import type { ActiveView, Bot, Thread } from "../types";
import { CrewLogo } from "./Icons";
import { Orb, botHue, type OrbState } from "./Orb";
import { Button, IconButton, Input, Kbd, Popover, cn } from "./ui";

export interface TitleBarProps {
  activeView: ActiveView;
  focusedLeaf: LeafNode | null;
  bots: Bot[];
  threads: Thread[];
  runningBotIds: Set<string>;
  failedBotIds: Set<string>;
  sidebarOpen: boolean;
  inspectorOpen: boolean;
  customPresets: SavedLayoutPreset[];
  onToggleSidebar: () => void;
  onOpenMobileSidebar: () => void;
  onToggleInspector: () => void;
  onOpenPalette: () => void;
  onApplyPreset: (preset: BuiltinPresetId) => void;
  onApplyCustomPreset: (preset: SavedLayoutPreset) => void;
  onSavePreset: (name: string) => void;
  onDeletePreset: (id: string) => void;
  onSplitRight: () => void;
  onSplitDown: () => void;
  onResetLayout: () => void;
}

const PRESET_ITEMS: { id: BuiltinPresetId; label: string; description: string }[] = [
  { id: "single", label: "Single", description: "One focused pane" },
  { id: "dual", label: "Dual", description: "Two sessions side by side" },
  { id: "workbench", label: "Workbench", description: "Chat + Diff + Terminal" },
  { id: "review", label: "PR Review", description: "PRs + Diff + Chat" },
  { id: "quad", label: "Quad", description: "2×2 workspace grid" },
];

function dirBasename(cwd?: string): string {
  if (!cwd) return "workspace";
  const parts = cwd.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? cwd;
}

export function TitleBar({
  activeView,
  focusedLeaf,
  bots,
  threads,
  runningBotIds,
  failedBotIds,
  sidebarOpen,
  inspectorOpen,
  customPresets,
  onToggleSidebar,
  onOpenMobileSidebar,
  onToggleInspector,
  onOpenPalette,
  onApplyPreset,
  onApplyCustomPreset,
  onSavePreset,
  onDeletePreset,
  onSplitRight,
  onSplitDown,
  onResetLayout,
}: TitleBarProps) {
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState("");

  const isMacDesktop =
    typeof window !== "undefined" && window.crewbaseDesktop?.platform === "darwin";

  const pane = focusedLeaf?.pane ?? null;
  const focusedThread =
    activeView.kind === "thread" && pane?.kind === "thread" && pane.threadId
      ? threads.find((t) => t.id === pane.threadId) ?? null
      : null;
  const dmBot =
    focusedThread?.kind === "dm" && focusedThread.botIds[0]
      ? bots.find((b) => b.id === focusedThread.botIds[0]) ?? null
      : null;

  const dmOrbState: OrbState = dmBot
    ? runningBotIds.has(dmBot.id)
      ? "running"
      : failedBotIds.has(dmBot.id)
        ? "failed"
        : "idle"
    : "idle";

  const handleSaveSubmit = (e: FormEvent, close: () => void) => {
    e.preventDefault();
    const trimmed = presetName.trim();
    if (!trimmed) return;
    onSavePreset(trimmed);
    setPresetName("");
    setSavingPreset(false);
    close();
  };

  const renderBreadcrumb = () => {
    if (activeView.kind === "routines") {
      return (
        <div className="flex items-center gap-1.5 min-w-0 text-[12.5px] font-medium text-primary">
          <Clock size={14} strokeWidth={1.75} className="text-muted shrink-0" />
          <span className="truncate">Routines</span>
        </div>
      );
    }
    if (activeView.kind === "skills") {
      return (
        <div className="flex items-center gap-1.5 min-w-0 text-[12.5px] font-medium text-primary">
          <BookOpen size={14} strokeWidth={1.75} className="text-muted shrink-0" />
          <span className="truncate">Skills</span>
        </div>
      );
    }
    if (activeView.kind === "usage" || activeView.kind === "library") {
      const Icon = activeView.kind === "usage" ? Activity : Library;
      return (
        <div className="flex items-center gap-1.5 min-w-0 text-[12.5px] font-medium text-primary">
          <Icon size={14} strokeWidth={1.75} className="text-muted shrink-0" />
          <span className="truncate">{activeView.kind === "usage" ? "Usage" : "Library"}</span>
        </div>
      );
    }
    if (activeView.kind === "settings") {
      return (
        <div className="flex items-center gap-1.5 min-w-0 text-[12.5px] font-medium text-primary">
          <Settings size={14} strokeWidth={1.75} className="text-muted shrink-0" />
          <span className="truncate">Settings</span>
        </div>
      );
    }
    if (activeView.kind === "empty" || !pane) {
      return (
        <div className="flex items-center gap-1.5 min-w-0 text-[12.5px] font-medium text-primary">
          <CrewLogo className="w-4 h-4 text-primary shrink-0" />
          <span className="truncate">crewbase</span>
        </div>
      );
    }

    if (pane.kind === "thread") {
      if (focusedThread?.kind === "dm" && dmBot) {
        return (
          <div className="flex items-center gap-1.5 min-w-0 text-[12.5px]">
            <Orb seed={dmBot.handle} hue={botHue(dmBot)} size={15} state={dmOrbState} />
            <span className="font-medium text-primary truncate">{dmBot.name}</span>
            <ChevronRight size={13} strokeWidth={1.75} className="text-muted shrink-0" />
            <span className="text-secondary truncate">
              {formatSessionTitle(focusedThread, dmBot)}
            </span>
          </div>
        );
      }
      if (focusedThread?.kind === "channel") {
        return (
          <div className="flex items-center gap-1.5 min-w-0 text-[12.5px]">
            <Hash size={14} strokeWidth={1.75} className="text-muted shrink-0" />
            <span className="font-medium text-primary truncate">{focusedThread.name}</span>
          </div>
        );
      }
      return (
        <div className="flex items-center gap-1.5 min-w-0 text-[12.5px] text-secondary">
          <MessageSquare size={14} strokeWidth={1.75} className="text-muted shrink-0" />
          <span className="truncate">Chat</span>
        </div>
      );
    }

    const kindMeta = {
      diff: { label: "Diff", Icon: GitCompareArrows },
      files: { label: "Files", Icon: FolderTree },
      prs: { label: "PRs", Icon: GitPullRequest },
      terminal: { label: "Terminal", Icon: Terminal },
    }[pane.kind];
    const KindIcon = kindMeta.Icon;

    return (
      <div className="flex items-center gap-1.5 min-w-0 text-[12.5px]">
        <KindIcon size={14} strokeWidth={1.75} className="text-muted shrink-0" />
        <span className="font-medium text-primary shrink-0">{kindMeta.label}</span>
        <ChevronRight size={13} strokeWidth={1.75} className="text-muted shrink-0" />
        <span className="font-mono text-[12px] text-secondary truncate">
          {dirBasename(pane.cwd)}
        </span>
      </div>
    );
  };

  return (
    <header
      className={cn(
        "h-[38px] shrink-0 border-b border-subtle bg-sidebar/95 select-none app-drag",
        "grid grid-cols-[auto_minmax(0,1fr)_auto] md:grid-cols-[1fr_minmax(150px,340px)_1fr] items-center gap-2 pr-2.5",
        isMacDesktop ? "pl-[78px]" : "pl-2.5",
      )}
    >
      {/* Left: Sidebar toggle + Breadcrumb */}
      <div className="flex items-center gap-2 min-w-0 app-no-drag">
        <span className="hidden md:inline-flex">
          <IconButton
            label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
            tooltip={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
            shortcut={["mod", "B"]}
            size="xs"
            active={sidebarOpen}
            icon={<PanelLeft size={15} strokeWidth={1.75} />}
            onClick={onToggleSidebar}
          />
        </span>
        <span className="inline-flex md:hidden">
          <IconButton
            label="Open sidebar"
            size="xs"
            icon={<PanelLeft size={15} strokeWidth={1.75} />}
            onClick={onOpenMobileSidebar}
          />
        </span>

        <span className="hidden md:block w-px h-3.5 bg-subtle shrink-0" aria-hidden="true" />
        <div className="hidden md:block min-w-0 flex-1 overflow-hidden">{renderBreadcrumb()}</div>
      </div>

      {/* Center: Command Palette trigger */}
      <div className="flex justify-center app-no-drag">
        <button
          type="button"
          onClick={onOpenPalette}
          aria-label="Open command palette"
          className={cn(
            "w-full max-w-[340px] h-[26px] px-2.5 rounded-[6px]",
            "bg-app/85 hover:bg-hover border border-subtle hover:border-default",
            "flex items-center justify-between gap-2 text-[12px] text-muted hover:text-secondary",
            "transition-colors duration-[90ms] cursor-pointer",
          )}
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <Search size={13} strokeWidth={1.75} className="shrink-0 text-muted" />
            <span className="truncate">Search or run a command…</span>
          </span>
          <span className="hidden sm:inline-flex"><Kbd keys={["mod", "K"]} size="xs" /></span>
        </button>
      </div>

      {/* Right: Layout Menu + Inspector Toggle */}
      <div className="flex items-center justify-end gap-1 app-no-drag">
        <Popover
          open={layoutMenuOpen}
          onOpenChange={(next) => {
            setLayoutMenuOpen(next);
            if (!next) {
              setSavingPreset(false);
              setPresetName("");
            }
          }}
          align="end"
          side="bottom"
          aria-label="Workspace layout"
          trigger={
            <IconButton
              label="Workspace layout"
              tooltip="Layout"
              size="xs"
              active={layoutMenuOpen}
              icon={<LayoutGrid size={15} strokeWidth={1.75} />}
            />
          }
          className="w-[244px] py-1.5"
        >
          {({ close }) => (
            <div className="text-[12.5px]">
              <div className="px-2.5 pt-1 pb-1 text-meta text-muted">Presets</div>
              <div className="px-1 space-y-0.5">
                {PRESET_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onApplyPreset(item.id);
                      close();
                    }}
                    className="w-full px-2 py-1.5 rounded-[5px] flex items-center justify-between gap-2 text-left text-secondary hover:bg-hover hover:text-primary transition-colors duration-[90ms] cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Square size={13} strokeWidth={1.75} className="text-muted shrink-0" />
                      <span className="truncate font-medium text-primary/90">{item.label}</span>
                    </span>
                    <span className="text-[11px] text-muted truncate">{item.description}</span>
                  </button>
                ))}
              </div>

              {customPresets.length > 0 && (
                <>
                  <div className="my-1.5 h-px bg-subtle" />
                  <div className="px-2.5 pt-0.5 pb-1 text-meta text-muted">Saved</div>
                  <div className="px-1 space-y-0.5">
                    {customPresets.map((cp) => (
                      <div
                        key={cp.id}
                        className="group flex items-center gap-1 rounded-[5px] hover:bg-hover"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onApplyCustomPreset(cp);
                            close();
                          }}
                          className="flex-1 min-w-0 px-2 py-1.5 text-left text-secondary group-hover:text-primary truncate cursor-pointer"
                        >
                          {cp.name}
                        </button>
                        <IconButton
                          label={`Delete layout ${cp.name}`}
                          size="xs"
                          variant="ghost"
                          icon={<Trash2 size={12} strokeWidth={1.75} />}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeletePreset(cp.id);
                          }}
                          className="opacity-0 group-hover:opacity-100 mr-1 text-muted hover:text-danger-text"
                        />
                      </div>
                    ))}
                  </div>
                </>
              )}

              <div className="my-1.5 h-px bg-subtle" />
              <div className="px-1 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    onSplitRight();
                    close();
                  }}
                  className="w-full px-2 py-1.5 rounded-[5px] flex items-center justify-between gap-2 text-secondary hover:bg-hover hover:text-primary transition-colors duration-[90ms] cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Columns2 size={14} strokeWidth={1.75} className="text-muted" />
                    <span>Split right</span>
                  </span>
                  <Kbd keys={["mod", "\\"]} size="xs" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSplitDown();
                    close();
                  }}
                  className="w-full px-2 py-1.5 rounded-[5px] flex items-center justify-between gap-2 text-secondary hover:bg-hover hover:text-primary transition-colors duration-[90ms] cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Rows2 size={14} strokeWidth={1.75} className="text-muted" />
                    <span>Split down</span>
                  </span>
                  <Kbd keys={["mod", "shift", "\\"]} size="xs" />
                </button>
              </div>

              <div className="my-1.5 h-px bg-subtle" />
              <div className="px-1 space-y-0.5">
                {savingPreset ? (
                  <form
                    onSubmit={(e) => handleSaveSubmit(e, close)}
                    className="px-1.5 py-1 flex items-center gap-1.5"
                  >
                    <Input
                      size="sm"
                      autoFocus
                      value={presetName}
                      onChange={(e) => setPresetName(e.target.value)}
                      placeholder="Preset name…"
                      maxLength={24}
                    />
                    <Button type="submit" variant="primary" size="sm" disabled={!presetName.trim()}>
                      Save
                    </Button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSavingPreset(true)}
                    className="w-full px-2 py-1.5 rounded-[5px] flex items-center gap-2 text-secondary hover:bg-hover hover:text-primary transition-colors duration-[90ms] cursor-pointer"
                  >
                    <Plus size={14} strokeWidth={1.75} className="text-muted" />
                    <span>Save current layout…</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onResetLayout();
                    close();
                  }}
                  className="w-full px-2 py-1.5 rounded-[5px] flex items-center gap-2 text-secondary hover:bg-hover hover:text-primary transition-colors duration-[90ms] cursor-pointer"
                >
                  <RotateCcw size={13} strokeWidth={1.75} className="text-muted" />
                  <span>Reset layout</span>
                </button>
              </div>
            </div>
          )}
        </Popover>

        <IconButton
          label={inspectorOpen ? "Hide inspector" : "Show inspector"}
          tooltip={inspectorOpen ? "Hide inspector" : "Show inspector"}
          shortcut={["mod", "I"]}
          size="xs"
          active={inspectorOpen}
          icon={<PanelRight size={15} strokeWidth={1.75} />}
          onClick={onToggleInspector}
        />
      </div>
    </header>
  );
}
