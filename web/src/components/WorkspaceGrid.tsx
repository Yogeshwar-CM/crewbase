import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildPresetLayout,
  closePane,
  findLeaf,
  listLeaves,
  setSplitRatio,
  splitPane,
  updatePane,
  type BuiltinPresetId,
  type LayoutNode,
  type LeafNode,
  type PaneConfig,
  type PaneKind,
  type SavedLayoutPreset,
} from "../layout";
import { ThreadView } from "../pages/ThreadView";
import { crewStore } from "../store";
import type { Bot, CrewEvent, Message, Run, Skill, Thread } from "../types";
import { BotAvatar } from "./BotAvatar";
import { DiffPane } from "./DiffPane";
import { FilesPane } from "./FilesPane";
import {
  ChatIcon,
  CloseIcon,
  FolderIcon,
  GearIcon,
  GitDiffIcon,
  HashIcon,
  LayoutGridIcon,
  MaximizeIcon,
  MenuIcon,
  MinimizeIcon,
  PlusIcon,
  PullRequestIcon,
  ResetIcon,
  SplitDownIcon,
  SplitRightIcon,
  TerminalIcon,
} from "./Icons";
import { ProviderBadge } from "./ProviderBadge";
import { PrsPane } from "./PrsPane";
import { TerminalPane } from "./TerminalPane";

interface WorkspaceGridProps {
  root: LayoutNode;
  activePaneId: string;
  customPresets: SavedLayoutPreset[];
  bots: Bot[];
  threads: Thread[];
  skills: Skill[];
  messagesByThread: Record<string, Message[]>;
  loadingThreads: Record<string, boolean>;
  runsById: Record<string, Run>;
  eventsByRunId: Record<string, CrewEvent[]>;
  fetchedRunDetails: Record<string, boolean>;
  onChangeLayout: (next: LayoutNode) => void;
  onChangeActivePane: (paneId: string) => void;
  onSavePreset: (name: string) => void;
  onDeletePreset: (id: string) => void;
  onOpenMobileSidebar: () => void;
  onOpenBotSettings: (bot: Bot) => void;
  onOpenChannelSettings: (thread: Thread) => void;
}

const PANE_KINDS: { id: PaneKind; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "thread", label: "Chat", icon: ChatIcon },
  { id: "diff", label: "Diff", icon: GitDiffIcon },
  { id: "files", label: "Files", icon: FolderIcon },
  { id: "prs", label: "PRs", icon: PullRequestIcon },
  { id: "terminal", label: "Terminal", icon: TerminalIcon },
];

const BUILTIN_PRESETS: { id: BuiltinPresetId; label: string }[] = [
  { id: "single", label: "Single" },
  { id: "dual", label: "Dual" },
  { id: "workbench", label: "Workbench" },
  { id: "review", label: "PR Review" },
  { id: "quad", label: "Quad" },
];

export function WorkspaceGrid({
  root,
  activePaneId,
  customPresets,
  bots,
  threads,
  skills,
  messagesByThread,
  loadingThreads,
  runsById,
  eventsByRunId,
  fetchedRunDetails,
  onChangeLayout,
  onChangeActivePane,
  onSavePreset,
  onDeletePreset,
  onOpenMobileSidebar,
  onOpenBotSettings,
  onOpenChannelSettings,
}: WorkspaceGridProps) {
  const [maximizedPaneId, setMaximizedPaneId] = useState<string | null>(null);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [customPathPaneId, setCustomPathPaneId] = useState<string | null>(null);
  const [customPathDraft, setCustomPathDraft] = useState("");

  const leaves = useMemo(() => listLeaves(root), [root]);
  const paneCount = leaves.length;
  const botsById = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots]);
  const threadsById = useMemo(() => new Map(threads.map((t) => [t.id, t])), [threads]);

  // Distinct bot workspaces available for Diff / Files / PRs / Terminal panes
  const workspaceOptions = useMemo(() => {
    const seen = new Set<string>();
    const opts: { label: string; path: string }[] = [];
    for (const b of bots) {
      if (b.workspace && !seen.has(b.workspace)) {
        seen.add(b.workspace);
        opts.push({ label: `${b.name} (${b.workspace.split("/").pop() || b.workspace})`, path: b.workspace });
      }
    }
    return opts;
  }, [bots]);

  const defaultCwd = workspaceOptions[0]?.path ?? "";

  // Clear maximize if that pane was closed
  useEffect(() => {
    if (maximizedPaneId && !findLeaf(root, maximizedPaneId)) {
      setMaximizedPaneId(null);
    }
  }, [root, maximizedPaneId]);

  const handleSplit = useCallback(
    (targetId: string, direction: "horizontal" | "vertical", kind?: PaneKind) => {
      const target = findLeaf(root, targetId);
      const currentKind = target?.pane.kind ?? "thread";
      const nextKind: PaneKind =
        kind ??
        (currentKind === "thread"
          ? direction === "horizontal"
            ? "diff"
            : "terminal"
          : "thread");

      // Pick a second thread when splitting a chat pane into another chat pane
      let nextThreadId = target?.pane.threadId ?? threads[0]?.id ?? null;
      if (nextKind === "thread" && threads.length > 1) {
        const openIds = new Set(leaves.map((l) => l.pane.threadId).filter(Boolean));
        const other = threads.find((t) => !openIds.has(t.id)) ?? threads.find((t) => t.id !== nextThreadId);
        if (other) nextThreadId = other.id;
      }

      const newPane: PaneConfig = {
        kind: nextKind,
        threadId: nextKind === "thread" ? nextThreadId : target?.pane.threadId ?? threads[0]?.id ?? null,
        cwd: target?.pane.cwd || defaultCwd,
      };
      const res = splitPane(root, targetId, direction, newPane);
      setMaximizedPaneId(null);
      onChangeLayout(res.root);
      onChangeActivePane(res.newPaneId);
    },
    [root, leaves, threads, defaultCwd, onChangeLayout, onChangeActivePane],
  );

  const handleClose = useCallback(
    (targetId: string) => {
      if (paneCount <= 1) return;
      const next = closePane(root, targetId);
      if (maximizedPaneId === targetId) setMaximizedPaneId(null);
      onChangeLayout(next);
      if (activePaneId === targetId) {
        const remaining = listLeaves(next);
        if (remaining[0]) onChangeActivePane(remaining[0].id);
      }
    },
    [root, paneCount, activePaneId, maximizedPaneId, onChangeLayout, onChangeActivePane],
  );

  // Keyboard shortcuts: Cmd/Ctrl+\ split right, Cmd/Ctrl+Shift+\ split down, Cmd/Ctrl+Shift+W close pane
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key === "\\") {
        e.preventDefault();
        handleSplit(activePaneId, e.shiftKey ? "vertical" : "horizontal");
      } else if (e.shiftKey && e.key.toLowerCase() === "w" && paneCount > 1) {
        e.preventDefault();
        handleClose(activePaneId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activePaneId, paneCount, handleSplit, handleClose]);

  const applyPreset = (presetId: BuiltinPresetId) => {
    const activeLeaf = findLeaf(root, activePaneId);
    const primaryThreadId = activeLeaf?.pane.threadId ?? threads[0]?.id ?? null;
    const secondaryThreadId =
      threads.find((t) => t.id !== primaryThreadId)?.id ?? primaryThreadId;
    const cwd = activeLeaf?.pane.cwd || defaultCwd;
    const built = buildPresetLayout(presetId, { primaryThreadId, secondaryThreadId, cwd });
    setMaximizedPaneId(null);
    onChangeLayout(built.root);
    onChangeActivePane(built.activePaneId);
  };

  // Send a review/code prompt from Diff/Files/PRs straight into an open chat pane
  const sendPromptToBot = useCallback(
    async (prompt: string) => {
      const chatLeaf = leaves.find((l) => l.pane.kind === "thread" && l.pane.threadId);
      let threadId = chatLeaf?.pane.threadId ?? threads[0]?.id ?? null;
      if (!threadId) {
        crewStore.pushToast("Create a bot first to send prompts.", "error");
        return;
      }
      if (!chatLeaf) {
        const res = splitPane(root, activePaneId, "horizontal", {
          kind: "thread",
          threadId,
          cwd: defaultCwd,
        });
        onChangeLayout(res.root);
        onChangeActivePane(res.newPaneId);
      } else {
        onChangeActivePane(chatLeaf.id);
      }
      await crewStore.sendMessage(threadId, prompt);
    },
    [leaves, threads, root, activePaneId, defaultCwd, onChangeLayout, onChangeActivePane],
  );

  const threadLabel = (t: Thread): string => {
    if (t.kind === "channel") return `#${t.name}`;
    const b = t.botIds[0] ? botsById.get(t.botIds[0]) : undefined;
    return b ? `${b.name} (@${b.handle})` : t.name;
  };

  const renderLeaf = (leaf: LeafNode) => {
    const isActive = leaf.id === activePaneId;
    const isMax = maximizedPaneId === leaf.id;
    const pane = leaf.pane;
    const thread = pane.threadId ? threadsById.get(pane.threadId) ?? threads[0] ?? null : threads[0] ?? null;
    const dmBot = thread?.kind === "dm" && thread.botIds[0] ? botsById.get(thread.botIds[0]) : undefined;
    const paneCwd = pane.cwd || dmBot?.workspace || defaultCwd;

    return (
      <div
        key={leaf.id}
        onMouseDown={() => {
          if (activePaneId !== leaf.id) onChangeActivePane(leaf.id);
        }}
        className={`h-full w-full flex flex-col min-w-0 min-h-0 bg-app overflow-hidden relative ${
          paneCount > 1 && isActive ? "ring-1 ring-inset ring-border-strong" : ""
        }`}
      >
        {/* Pane Chrome Header */}
        <div
          className={`h-9 px-2 flex items-center justify-between gap-2 border-b shrink-0 select-none ${
            isActive && paneCount > 1
              ? "bg-elevated/80 border-border-default"
              : "bg-sidebar/80 border-border-subtle"
          }`}
        >
          {/* Left: View Switcher + Context */}
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="inline-flex items-center rounded-md bg-app/70 border border-border-subtle p-0.5 shrink-0">
              {PANE_KINDS.map((k) => {
                const Icon = k.icon;
                const selected = pane.kind === k.id;
                return (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() =>
                      onChangeLayout(
                        updatePane(root, leaf.id, {
                          kind: k.id,
                          threadId: pane.threadId ?? threads[0]?.id ?? null,
                          cwd: paneCwd,
                        }),
                      )
                    }
                    title={k.label}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors ${
                      selected
                        ? "bg-active text-fg"
                        : "text-fg-muted hover:text-fg hover:bg-hover/60"
                    }`}
                  >
                    <Icon className="w-3 h-3 shrink-0" />
                    <span className="hidden lg:inline">{k.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Thread selector OR Workspace selector */}
            {pane.kind === "thread" ? (
              <div className="flex items-center gap-1.5 min-w-0">
                {dmBot ? (
                  <BotAvatar icon={dmBot.emoji} name={dmBot.name} provider={dmBot.provider} size="xs" />
                ) : thread?.kind === "channel" ? (
                  <HashIcon className="w-3.5 h-3.5 text-fg-muted shrink-0" />
                ) : null}
                <select
                  value={thread?.id ?? ""}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const nextThread = threadsById.get(nextId);
                    const nextBot = nextThread?.kind === "dm" ? botsById.get(nextThread.botIds[0]) : undefined;
                    onChangeLayout(
                      updatePane(root, leaf.id, {
                        threadId: nextId,
                        cwd: nextBot?.workspace || paneCwd,
                      }),
                    );
                  }}
                  aria-label="Select session"
                  className="bg-transparent text-[12px] font-medium text-fg hover:bg-hover rounded px-1 py-0.5 max-w-[180px] truncate cursor-pointer focus:outline-none"
                >
                  {threads.map((t) => (
                    <option key={t.id} value={t.id} className="bg-surface text-fg">
                      {threadLabel(t)}
                    </option>
                  ))}
                </select>
                {dmBot && <ProviderBadge provider={dmBot.provider} compact />}
              </div>
            ) : customPathPaneId === leaf.id ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = customPathDraft.trim();
                  if (v) onChangeLayout(updatePane(root, leaf.id, { cwd: v }));
                  setCustomPathPaneId(null);
                }}
                className="flex items-center gap-1 min-w-0"
              >
                <input
                  type="text"
                  autoFocus
                  value={customPathDraft}
                  onChange={(e) => setCustomPathDraft(e.target.value)}
                  onBlur={() => setCustomPathPaneId(null)}
                  placeholder="/path/to/repo"
                  className="px-1.5 py-0.5 rounded bg-app border border-border-strong text-[11px] font-mono text-fg w-44 focus:outline-none"
                />
              </form>
            ) : (
              <div className="flex items-center gap-1 min-w-0">
                <select
                  value={workspaceOptions.some((o) => o.path === paneCwd) ? paneCwd : "__custom__"}
                  onChange={(e) => {
                    if (e.target.value === "__enter__") {
                      setCustomPathDraft(paneCwd);
                      setCustomPathPaneId(leaf.id);
                      return;
                    }
                    onChangeLayout(updatePane(root, leaf.id, { cwd: e.target.value }));
                  }}
                  aria-label="Select workspace"
                  title={paneCwd}
                  className="bg-transparent text-[11.5px] font-mono text-fg-secondary hover:text-fg hover:bg-hover rounded px-1 py-0.5 max-w-[185px] truncate cursor-pointer focus:outline-none"
                >
                  {!workspaceOptions.some((o) => o.path === paneCwd) && paneCwd && (
                    <option value="__custom__" className="bg-surface text-fg">
                      {paneCwd.split("/").pop() || paneCwd}
                    </option>
                  )}
                  {workspaceOptions.map((o) => (
                    <option key={o.path} value={o.path} className="bg-surface text-fg">
                      {o.label}
                    </option>
                  ))}
                  <option value="__enter__" className="bg-surface text-fg">
                    Custom path…
                  </option>
                </select>
              </div>
            )}
          </div>

          {/* Right: Thread Actions + Split / Maximize / Close */}
          <div className="flex items-center gap-0.5 shrink-0">
            {pane.kind === "thread" && thread && (
              <>
                <button
                  type="button"
                  onClick={() => void crewStore.resetThread(thread.id)}
                  title="Reset CLI session context (keeps memory)"
                  className="p-1 rounded text-fg-muted hover:text-fg hover:bg-hover transition-colors"
                >
                  <ResetIcon className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (thread.kind === "dm" && dmBot) onOpenBotSettings(dmBot);
                    else onOpenChannelSettings(thread);
                  }}
                  title={thread.kind === "dm" ? "Bot settings" : "Channel settings"}
                  className="p-1 rounded text-fg-muted hover:text-fg hover:bg-hover transition-colors"
                >
                  <GearIcon className="w-3.5 h-3.5" />
                </button>
                <span className="w-px h-3.5 bg-border-subtle mx-0.5" />
              </>
            )}

            <button
              type="button"
              onClick={() => handleSplit(leaf.id, "horizontal")}
              title="Split right (⌘\)"
              className="p-1 rounded text-fg-muted hover:text-fg hover:bg-hover transition-colors"
            >
              <SplitRightIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleSplit(leaf.id, "vertical")}
              title="Split down (⌘⇧\)"
              className="p-1 rounded text-fg-muted hover:text-fg hover:bg-hover transition-colors"
            >
              <SplitDownIcon className="w-3.5 h-3.5" />
            </button>
            {paneCount > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setMaximizedPaneId(isMax ? null : leaf.id)}
                  title={isMax ? "Restore split layout" : "Maximize pane"}
                  className="p-1 rounded text-fg-muted hover:text-fg hover:bg-hover transition-colors"
                >
                  {isMax ? <MinimizeIcon className="w-3.5 h-3.5" /> : <MaximizeIcon className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => handleClose(leaf.id)}
                  title="Close pane (⌘⇧W)"
                  className="p-1 rounded text-fg-muted hover:text-danger-text hover:bg-danger-soft transition-colors"
                >
                  <CloseIcon className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Pane Body */}
        <div className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">
          {pane.kind === "thread" ? (
            thread ? (
              <ThreadView
                thread={thread}
                bots={bots}
                skills={skills}
                messages={messagesByThread[thread.id] ?? []}
                loading={Boolean(loadingThreads[thread.id])}
                runsById={runsById}
                eventsByRunId={eventsByRunId}
                fetchedRunDetails={fetchedRunDetails}
                embedded
                onOpenMobileSidebar={onOpenMobileSidebar}
                onOpenBotSettings={onOpenBotSettings}
                onOpenChannelSettings={onOpenChannelSettings}
              />
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-fg-muted">
                No conversation selected.
              </div>
            )
          ) : pane.kind === "diff" ? (
            <DiffPane cwd={paneCwd} onSendPrompt={sendPromptToBot} />
          ) : pane.kind === "files" ? (
            <FilesPane cwd={paneCwd} onSendPrompt={sendPromptToBot} />
          ) : pane.kind === "prs" ? (
            <PrsPane cwd={paneCwd} onSendPrompt={sendPromptToBot} />
          ) : (
            <TerminalPane cwd={paneCwd} />
          )}
        </div>
      </div>
    );
  };

  const maximizedLeaf = maximizedPaneId ? findLeaf(root, maximizedPaneId) : null;

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full bg-app">
      {/* Top Workbench Bar (Presets + Quick Split Controls) */}
      <div className="h-10 px-3 flex items-center justify-between gap-2 border-b border-border-subtle bg-sidebar/90 shrink-0 select-none app-drag">
        <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto app-no-drag">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            className="md:hidden p-1 rounded text-fg-muted hover:text-fg hover:bg-hover shrink-0"
            aria-label="Open sidebar"
          >
            <MenuIcon className="w-4 h-4" />
          </button>

          <LayoutGridIcon className="w-3.5 h-3.5 text-fg-muted shrink-0 hidden sm:block" />

          <div className="inline-flex items-center gap-0.5 rounded-md bg-app/80 border border-border-subtle p-0.5">
            {BUILTIN_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className="px-2 py-0.5 rounded text-[11px] font-medium text-fg-secondary hover:text-fg hover:bg-hover transition-colors whitespace-nowrap"
              >
                {p.label}
              </button>
            ))}
          </div>

          {customPresets.map((cp) => (
            <span
              key={cp.id}
              className="inline-flex items-center rounded-md bg-elevated border border-border-subtle text-[11px] text-fg-secondary overflow-hidden shrink-0"
            >
              <button
                type="button"
                onClick={() => {
                  setMaximizedPaneId(null);
                  onChangeLayout(cp.root);
                  const first = listLeaves(cp.root)[0];
                  if (first) onChangeActivePane(first.id);
                }}
                className="px-2 py-0.5 hover:bg-hover hover:text-fg transition-colors"
              >
                {cp.name}
              </button>
              <button
                type="button"
                onClick={() => onDeletePreset(cp.id)}
                title={`Delete layout "${cp.name}"`}
                className="px-1 py-0.5 text-fg-muted hover:text-danger-text hover:bg-danger-soft transition-colors"
              >
                ×
              </button>
            </span>
          ))}

          {savingPreset ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const name = presetName.trim();
                if (name) onSavePreset(name);
                setPresetName("");
                setSavingPreset(false);
              }}
              className="inline-flex items-center gap-1 shrink-0"
            >
              <input
                type="text"
                autoFocus
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setSavingPreset(false);
                    setPresetName("");
                  }
                }}
                placeholder="Layout name…"
                maxLength={24}
                className="px-2 py-0.5 rounded bg-app border border-border-strong text-[11px] text-fg w-28 focus:outline-none"
              />
              <button
                type="submit"
                className="px-2 py-0.5 rounded bg-accent text-accent-fg text-[11px] font-medium"
              >
                Save
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setSavingPreset(true)}
              title="Save current split layout as a reusable preset"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] text-fg-muted hover:text-fg hover:bg-hover border border-dashed border-border-default transition-colors shrink-0"
            >
              <PlusIcon className="w-3 h-3" />
              <span className="hidden xl:inline">Save layout</span>
            </button>
          )}
        </div>

        {/* Right: Quick open panes */}
        <div className="flex items-center gap-1 shrink-0 app-no-drag">
          {(
            [
              { kind: "thread" as PaneKind, label: "Session", icon: ChatIcon, dir: "horizontal" as const },
              { kind: "diff" as PaneKind, label: "Diff", icon: GitDiffIcon, dir: "horizontal" as const },
              { kind: "files" as PaneKind, label: "Files", icon: FolderIcon, dir: "horizontal" as const },
              { kind: "prs" as PaneKind, label: "PRs", icon: PullRequestIcon, dir: "horizontal" as const },
              { kind: "terminal" as PaneKind, label: "Terminal", icon: TerminalIcon, dir: "vertical" as const },
            ] as const
          ).map((btn) => {
            const Icon = btn.icon;
            return (
              <button
                key={btn.kind}
                type="button"
                onClick={() => handleSplit(activePaneId, btn.dir, btn.kind)}
                title={`Open ${btn.label} in a split pane`}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-fg-secondary hover:text-fg bg-elevated/60 hover:bg-hover border border-border-subtle transition-colors"
              >
                <Icon className="w-3 h-3" />
                <span className="hidden md:inline">{btn.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Split Pane Canvas */}
      <div className="flex-1 min-h-0 min-w-0 relative overflow-hidden">
        {maximizedLeaf ? (
          renderLeaf(maximizedLeaf)
        ) : (
          <SplitTreeNode
            node={root}
            renderLeaf={renderLeaf}
            onResize={(splitId, ratio) => onChangeLayout(setSplitRatio(root, splitId, ratio))}
          />
        )}
      </div>
    </div>
  );
}

function SplitTreeNode({
  node,
  renderLeaf,
  onResize,
}: {
  node: LayoutNode;
  renderLeaf: (leaf: LeafNode) => React.ReactNode;
  onResize: (splitId: string, ratio: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  if (node.type === "leaf") {
    return <>{renderLeaf(node)}</>;
  }

  const isHorizontal = node.direction === "horizontal";

  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;
    setDragging(true);

    const onMove = (ev: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      if (isHorizontal) {
        if (rect.width <= 0) return;
        onResize(node.id, (ev.clientX - rect.left) / rect.width);
      } else {
        if (rect.height <= 0) return;
        onResize(node.id, (ev.clientY - rect.top) / rect.height);
      }
    };

    const onUp = () => {
      setDragging(false);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <div
      ref={containerRef}
      className={`h-full w-full flex min-w-0 min-h-0 ${isHorizontal ? "flex-row" : "flex-col"}`}
    >
      <div style={{ flex: `${node.ratio} 1 0%` }} className="min-w-0 min-h-0 overflow-hidden flex">
        <SplitTreeNode node={node.a} renderLeaf={renderLeaf} onResize={onResize} />
      </div>

      <div
        role="separator"
        aria-orientation={isHorizontal ? "vertical" : "horizontal"}
        onMouseDown={startDrag}
        onDoubleClick={() => onResize(node.id, 0.5)}
        title="Drag to resize · Double-click to reset"
        className={`shrink-0 transition-colors relative z-10 ${
          isHorizontal
            ? "w-[4px] cursor-col-resize hover:bg-border-strong"
            : "h-[4px] cursor-row-resize hover:bg-border-strong"
        } ${dragging ? "bg-fg/40" : "bg-border-subtle"}`}
      />

      <div style={{ flex: `${1 - node.ratio} 1 0%` }} className="min-w-0 min-h-0 overflow-hidden flex">
        <SplitTreeNode node={node.b} renderLeaf={renderLeaf} onResize={onResize} />
      </div>
    </div>
  );
}
