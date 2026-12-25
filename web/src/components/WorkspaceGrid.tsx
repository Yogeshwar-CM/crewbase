import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Columns2,
  FolderTree,
  GitBranch,
  GitCompareArrows,
  GitPullRequest,
  Hash,
  Maximize2,
  MessageSquare,
  Minimize2,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Rows2,
  SlidersHorizontal,
  Terminal,
  X,
} from "lucide-react";
import {
  closePane,
  findLeaf,
  listLeaves,
  setSplitRatio,
  splitPane,
  updatePane,
  type LayoutNode,
  type LeafNode,
  type PaneConfig,
  type PaneKind,
} from "../layout";
import { ThreadView } from "../pages/ThreadView";
import { crewStore, formatSessionTitle } from "../store";
import type { Bot, Skill, Thread } from "../types";
import { Orb, botHue, botHueStyle, type OrbState } from "./Orb";
import {
  cn,
  DURATIONS,
  EASE_OUT,
  IconButton,
  Menu,
  SPRING_LAYOUT,
  useReducedMotion,
  type MenuEntry,
} from "./ui";

const DiffPane = lazy(() => import("./DiffPane").then((m) => ({ default: m.DiffPane })));
const FilesPane = lazy(() => import("./FilesPane").then((m) => ({ default: m.FilesPane })));
const PrsPane = lazy(() => import("./PrsPane").then((m) => ({ default: m.PrsPane })));
const TerminalPane = lazy(() =>
  import("./TerminalPane").then((m) => ({ default: m.TerminalPane })),
);

function PaneFallback({ label }: { label: string }) {
  return (
    <div className="h-full w-full flex items-center justify-center text-[12px] text-muted bg-app">
      Loading {label}…
    </div>
  );
}

export interface WorkspaceGridProps {
  root: LayoutNode;
  activePaneId: string;
  maximizedPaneId: string | null;
  bots: Bot[];
  threads: Thread[];
  skills: Skill[];
  runningBotIds: Set<string>;
  failedBotIds: Set<string>;
  onChangeLayout: (next: LayoutNode) => void;
  onChangeActivePane: (paneId: string) => void;
  onChangeMaximizedPane: (paneId: string | null) => void;
  onCreateSession: (bot: Bot, opts?: { worktree?: boolean }) => void;
  onOpenMobileSidebar: () => void;
  onOpenBotSettings: (bot: Bot) => void;
  onOpenChannelSettings: (thread: Thread) => void;
}

const PANE_KIND_META: Record<
  PaneKind,
  { label: string; Icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }> }
> = {
  thread: { label: "Chat", Icon: MessageSquare },
  diff: { label: "Diff", Icon: GitCompareArrows },
  files: { label: "Files", Icon: FolderTree },
  prs: { label: "PRs", Icon: GitPullRequest },
  terminal: { label: "Terminal", Icon: Terminal },
};

const PANE_KIND_ORDER: PaneKind[] = ["thread", "diff", "files", "prs", "terminal"];

function dirBasename(cwd: string): string {
  if (!cwd) return "workspace";
  const parts = cwd.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? cwd;
}

export const WorkspaceGrid = memo(function WorkspaceGrid({
  root,
  activePaneId,
  maximizedPaneId,
  bots,
  threads,
  skills,
  runningBotIds,
  failedBotIds,
  onChangeLayout,
  onChangeActivePane,
  onChangeMaximizedPane,
  onCreateSession,
  onOpenMobileSidebar,
  onOpenBotSettings,
  onOpenChannelSettings,
}: WorkspaceGridProps) {
  const reduced = useReducedMotion();
  const mountedRef = useRef(false);
  const [draggingSplitId, setDraggingSplitId] = useState<string | null>(null);
  const [openMenuLeafId, setOpenMenuLeafId] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
  }, []);

  const leaves = useMemo(() => listLeaves(root), [root]);
  const paneCount = leaves.length;
  const botsById = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots]);
  const threadsById = useMemo(() => new Map(threads.map((t) => [t.id, t])), [threads]);
  const defaultCwd = bots[0]?.workspace ?? "";

  // Clear maximize if that pane was closed
  useEffect(() => {
    if (maximizedPaneId && !findLeaf(root, maximizedPaneId)) {
      onChangeMaximizedPane(null);
    }
  }, [root, maximizedPaneId, onChangeMaximizedPane]);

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

      let nextThreadId = target?.pane.threadId ?? threads[0]?.id ?? null;
      if (nextKind === "thread" && threads.length > 1) {
        const openIds = new Set(leaves.map((l) => l.pane.threadId).filter(Boolean));
        const other =
          threads.find((t) => !openIds.has(t.id)) ?? threads.find((t) => t.id !== nextThreadId);
        if (other) nextThreadId = other.id;
      }

      const newPane: PaneConfig = {
        kind: nextKind,
        threadId:
          nextKind === "thread"
            ? nextThreadId
            : target?.pane.threadId ?? threads[0]?.id ?? null,
        cwd: target?.pane.cwd || defaultCwd,
      };
      const res = splitPane(root, targetId, direction, newPane);
      onChangeMaximizedPane(null);
      onChangeLayout(res.root);
      onChangeActivePane(res.newPaneId);
    },
    [root, leaves, threads, defaultCwd, onChangeLayout, onChangeActivePane, onChangeMaximizedPane],
  );

  const handleClose = useCallback(
    (targetId: string) => {
      if (paneCount <= 1) return;
      const next = closePane(root, targetId);
      if (maximizedPaneId === targetId) onChangeMaximizedPane(null);
      onChangeLayout(next);
      if (activePaneId === targetId) {
        const remaining = listLeaves(next);
        if (remaining[0]) onChangeActivePane(remaining[0].id);
      }
    },
    [root, paneCount, activePaneId, maximizedPaneId, onChangeLayout, onChangeActivePane, onChangeMaximizedPane],
  );

  // Send a review/code prompt from Diff/Files/PRs straight into an open chat pane
  const sendPromptToBot = useCallback(
    async (prompt: string) => {
      const chatLeaf = leaves.find((l) => l.pane.kind === "thread" && l.pane.threadId);
      const threadId = chatLeaf?.pane.threadId ?? threads[0]?.id ?? null;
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

  const renderLeaf = (leaf: LeafNode, isMaximizedView = false) => {
    const isActive = leaf.id === activePaneId;
    const isMax = maximizedPaneId === leaf.id;
    const pane = leaf.pane;
    const thread = pane.threadId
      ? threadsById.get(pane.threadId) ?? threads[0] ?? null
      : threads[0] ?? null;
    const dmBot =
      thread?.kind === "dm" && thread.botIds[0] ? botsById.get(thread.botIds[0]) : undefined;
    const channelFirstBot =
      thread?.kind === "channel" && thread.botIds[0] ? botsById.get(thread.botIds[0]) : undefined;
    const paneCwd =
      (pane.kind === "thread" && thread?.worktreePath) ||
      pane.cwd ||
      thread?.worktreePath ||
      dmBot?.workspace ||
      defaultCwd;
    const cwdBot = bots.find((b) => b.workspace === paneCwd);

    const accentBot = pane.kind === "thread" ? (dmBot ?? channelFirstBot) : (cwdBot ?? dmBot);
    const paneHue = accentBot ? botHue(accentBot) : null;

    const dmOrbState: OrbState = dmBot
      ? runningBotIds.has(dmBot.id)
        ? "running"
        : failedBotIds.has(dmBot.id)
          ? "failed"
          : "idle"
      : "idle";

    const menuItems: MenuEntry[] = [
      { type: "label", label: "Switch view" },
      ...PANE_KIND_ORDER.map((k): MenuEntry => {
        const MetaIcon = PANE_KIND_META[k].Icon;
        return {
          id: `kind-${k}`,
          label: PANE_KIND_META[k].label,
          icon: <MetaIcon size={14} strokeWidth={1.75} />,
          checked: pane.kind === k,
          onSelect: () => {
            onChangeLayout(
              updatePane(root, leaf.id, {
                kind: k,
                threadId: pane.threadId ?? threads[0]?.id ?? null,
                cwd: paneCwd,
              }),
            );
          },
        };
      }),
      ...(pane.kind === "thread" && thread
        ? ([
            { type: "separator" },
            ...(dmBot
              ? [
                  {
                    id: "new-session",
                    label: "New session",
                    icon: <Plus size={14} strokeWidth={1.75} />,
                    shortcut: ["mod", "N"],
                    onSelect: () => onCreateSession(dmBot),
                  },
                  {
                    id: "new-worktree-session",
                    label: "New isolated copy (worktree)",
                    icon: <GitBranch size={14} strokeWidth={1.75} />,
                    onSelect: () => onCreateSession(dmBot, { worktree: true }),
                  },
                ]
              : []),
            {
              id: "reset-context",
              label: "Reset context",
              icon: <RotateCcw size={14} strokeWidth={1.75} />,
              onSelect: () => void crewStore.resetThread(thread.id),
            },
            {
              id: "thread-settings",
              label: thread.kind === "dm" ? "Bot settings" : "Channel settings",
              icon: <SlidersHorizontal size={14} strokeWidth={1.75} />,
              onSelect: () => {
                if (thread.kind === "dm" && dmBot) onOpenBotSettings(dmBot);
                else onOpenChannelSettings(thread);
              },
            },
          ] as MenuEntry[])
        : []),
      { type: "separator" },
      {
        id: "split-right",
        label: "Split right",
        icon: <Columns2 size={14} strokeWidth={1.75} />,
        shortcut: ["mod", "\\"],
        onSelect: () => handleSplit(leaf.id, "horizontal"),
      },
      {
        id: "split-down",
        label: "Split down",
        icon: <Rows2 size={14} strokeWidth={1.75} />,
        shortcut: ["mod", "shift", "\\"],
        onSelect: () => handleSplit(leaf.id, "vertical"),
      },
      ...(paneCount > 1 || isMax
        ? ([
            {
              id: "maximize",
              label: isMax ? "Restore split layout" : "Maximize pane",
              icon: isMax ? (
                <Minimize2 size={14} strokeWidth={1.75} />
              ) : (
                <Maximize2 size={14} strokeWidth={1.75} />
              ),
              shortcut: ["mod", "shift", "M"],
              onSelect: () => onChangeMaximizedPane(isMax ? null : leaf.id),
            },
          ] as MenuEntry[])
        : []),
      ...(paneCount > 1
        ? ([
            {
              id: "close",
              label: "Close pane",
              icon: <X size={14} strokeWidth={1.75} />,
              shortcut: ["mod", "W"],
              danger: true,
              onSelect: () => handleClose(leaf.id),
            },
          ] as MenuEntry[])
        : []),
    ];

    const KindIcon = PANE_KIND_META[pane.kind].Icon;
    const isMenuOpen = openMenuLeafId === leaf.id;
    const showActions = isActive || isMenuOpen;

    return (
      <motion.div
        key={leaf.id}
        initial={
          !mountedRef.current || reduced
            ? false
            : isMaximizedView
              ? { opacity: 0.92, scale: 0.985 }
              : { opacity: 0, scale: 0.988 }
        }
        animate={{ opacity: 1, scale: 1 }}
        transition={
          reduced
            ? { duration: DURATIONS.reducedFade }
            : isMaximizedView
              ? SPRING_LAYOUT
              : { duration: DURATIONS.menu, ease: EASE_OUT }
        }
        style={paneHue !== null ? botHueStyle(paneHue) : undefined}
        onMouseDown={() => {
          if (activePaneId !== leaf.id) onChangeActivePane(leaf.id);
        }}
        className="group/pane h-full w-full flex flex-col min-w-0 min-h-0 bg-app overflow-hidden relative"
      >
        {/* Single 34px Pane Header */}
        <div
          className={cn(
            "h-[34px] px-2.5 flex items-center justify-between gap-2 border-b border-subtle shrink-0 select-none relative transition-colors duration-[90ms]",
            isActive && paneCount > 1 ? "bg-sidebar/75" : "bg-app",
          )}
        >
          {/* Focused pane 1px top accent line in bot's hue */}
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute top-0 left-0 right-0 h-[1.5px] transition-opacity duration-[140ms]",
              isActive && paneCount > 1 ? "opacity-100" : "opacity-0",
              "bg-brand",
            )}
          />

          {/* Left: Kind icon / Orb + Title */}
          <div
            className={cn(
              "flex items-center gap-2 min-w-0 flex-1 text-[12.5px] transition-opacity duration-[90ms]",
              isActive ? "opacity-100" : "opacity-60 group-hover/pane:opacity-85",
            )}
          >
            {pane.kind === "thread" ? (
              thread?.kind === "dm" && dmBot ? (
                <>
                  <Orb seed={dmBot.handle} hue={botHue(dmBot)} size={20} state={dmOrbState} />
                  <span
                    className={cn(
                      "font-medium truncate shrink-0",
                      isActive ? "bot-name-tint" : "text-secondary",
                    )}
                  >
                    {dmBot.name}
                  </span>
                  <span className="text-muted/60 shrink-0">·</span>
                  <span className="text-secondary truncate">
                    {formatSessionTitle(thread, dmBot)}
                  </span>
                  {thread.worktreeBranch && (
                    <span
                      title={thread.worktreePath ?? thread.worktreeBranch}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-elevated border border-subtle font-mono text-[10.5px] text-muted shrink-0 max-w-[160px] truncate"
                    >
                      <GitBranch size={10} strokeWidth={1.75} className="shrink-0" />
                      <span className="truncate">{thread.worktreeBranch}</span>
                    </span>
                  )}
                </>
              ) : thread?.kind === "channel" ? (
                <>
                  <Hash size={14} strokeWidth={1.75} className="text-muted shrink-0" />
                  <span className="font-medium text-primary truncate">{thread.name}</span>
                  {(() => {
                    const members = thread.botIds.map((id) => botsById.get(id)).filter((b): b is Bot => Boolean(b));
                    const working = members.filter((m) => runningBotIds.has(m.id)).length;
                    return (
                      <span className="hidden sm:flex items-center gap-2 pl-2 ml-0.5 border-l border-subtle shrink-0">
                        <span className="flex items-center -space-x-1">
                          {members.map((m) => (
                            <span key={m.id} className="rounded-[6px] ring-2 ring-[var(--bg-app)]" title={m.name}>
                              <Orb seed={m.handle} hue={botHue(m)} size={18} state={runningBotIds.has(m.id) ? "running" : "idle"} />
                            </span>
                          ))}
                        </span>
                        <span className="text-[11.5px] text-muted whitespace-nowrap">
                          {working > 0 ? (
                            <><span className="text-secondary">{working} of {members.length}</span> working</>
                          ) : (
                            `${members.length} ${members.length === 1 ? "bot" : "bots"}`
                          )}
                        </span>
                      </span>
                    );
                  })()}
                </>
              ) : (
                <>
                  <MessageSquare size={14} strokeWidth={1.75} className="text-muted shrink-0" />
                  <span className="font-medium text-secondary truncate">Chat</span>
                </>
              )
            ) : (
              <>
                <KindIcon size={14} strokeWidth={1.75} className="text-muted shrink-0" />
                <span className="font-medium text-primary shrink-0">
                  {PANE_KIND_META[pane.kind].label}
                </span>
                <span className="text-muted/60 shrink-0">·</span>
                <span className="font-mono text-[11.5px] text-secondary truncate" title={paneCwd}>
                  {dirBasename(paneCwd)}
                </span>
              </>
            )}
          </div>

          {/* Right: Actions (visible on focused pane or hover) */}
          <div
            className={cn(
              "flex items-center gap-0.5 shrink-0 transition-opacity duration-[90ms]",
              showActions
                ? "opacity-100"
                : "opacity-0 group-hover/pane:opacity-100 focus-within:opacity-100",
            )}
          >
            <Menu
              open={isMenuOpen}
              onOpenChange={(next) => setOpenMenuLeafId(next ? leaf.id : null)}
              align="end"
              side="bottom"
              width={216}
              items={menuItems}
              aria-label="Pane view and actions"
              trigger={
                <IconButton
                  label="Switch pane view or actions"
                  tooltip="View & actions"
                  size="xs"
                  active={isMenuOpen}
                  icon={<MoreHorizontal size={14} strokeWidth={1.75} />}
                />
              }
            />

            <IconButton
              label="Split right"
              tooltip="Split right"
              shortcut={["mod", "\\"]}
              size="xs"
              icon={<Columns2 size={13.5} strokeWidth={1.75} />}
              onClick={() => handleSplit(leaf.id, "horizontal")}
            />

            <IconButton
              label="Split down"
              tooltip="Split down"
              shortcut={["mod", "shift", "\\"]}
              size="xs"
              icon={<Rows2 size={13.5} strokeWidth={1.75} />}
              onClick={() => handleSplit(leaf.id, "vertical")}
            />

            {(paneCount > 1 || isMax) && (
              <IconButton
                label={isMax ? "Restore layout" : "Maximize pane"}
                tooltip={isMax ? "Restore layout" : "Maximize pane"}
                shortcut={["mod", "shift", "M"]}
                size="xs"
                active={isMax}
                icon={
                  isMax ? (
                    <Minimize2 size={13.5} strokeWidth={1.75} />
                  ) : (
                    <Maximize2 size={13.5} strokeWidth={1.75} />
                  )
                }
                onClick={() => onChangeMaximizedPane(isMax ? null : leaf.id)}
              />
            )}

            {paneCount > 1 && (
              <IconButton
                label="Close pane"
                tooltip="Close pane"
                shortcut={["mod", "W"]}
                size="xs"
                icon={<X size={13.5} strokeWidth={1.75} />}
                onClick={() => handleClose(leaf.id)}
                className="hover:text-danger-text hover:bg-danger-soft"
              />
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
                embedded
                onOpenMobileSidebar={onOpenMobileSidebar}
                onOpenBotSettings={onOpenBotSettings}
                onOpenChannelSettings={onOpenChannelSettings}
              />
            ) : (
              <div className="h-full flex items-center justify-center text-ui-sm text-muted">
                No conversation selected.
              </div>
            )
          ) : pane.kind === "diff" ? (
            <Suspense fallback={<PaneFallback label="diff" />}>
              <DiffPane
                cwd={paneCwd}
                onCwdChange={(nextCwd) => onChangeLayout(updatePane(root, leaf.id, { cwd: nextCwd }))}
                onSendPrompt={sendPromptToBot}
              />
            </Suspense>
          ) : pane.kind === "files" ? (
            <Suspense fallback={<PaneFallback label="files" />}>
              <FilesPane
                cwd={paneCwd}
                focusPath={pane.focusPath}
                onFocusConsumed={() => onChangeLayout(updatePane(root, leaf.id, { focusPath: undefined }))}
                onCwdChange={(nextCwd) =>
                  onChangeLayout(updatePane(root, leaf.id, { cwd: nextCwd, focusPath: undefined }))
                }
                onSendPrompt={sendPromptToBot}
              />
            </Suspense>
          ) : pane.kind === "prs" ? (
            <Suspense fallback={<PaneFallback label="pull requests" />}>
              <PrsPane
                cwd={paneCwd}
                onCwdChange={(nextCwd) => onChangeLayout(updatePane(root, leaf.id, { cwd: nextCwd }))}
                onSendPrompt={sendPromptToBot}
              />
            </Suspense>
          ) : (
            <Suspense fallback={<PaneFallback label="terminal" />}>
              <TerminalPane
                cwd={paneCwd}
                onCwdChange={(nextCwd) => onChangeLayout(updatePane(root, leaf.id, { cwd: nextCwd }))}
              />
            </Suspense>
          )}
        </div>
      </motion.div>
    );
  };

  const maximizedLeaf = maximizedPaneId ? findLeaf(root, maximizedPaneId) : null;

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full bg-app relative overflow-hidden">
      <AnimatePresence mode="popLayout" initial={false}>
        {maximizedLeaf ? (
          <div key={`max-${maximizedLeaf.id}`} className="flex-1 min-h-0 min-w-0 flex">
            {renderLeaf(maximizedLeaf, true)}
          </div>
        ) : (
          <div key="split-canvas" className="flex-1 min-h-0 min-w-0 flex">
            <SplitTreeNode
              node={root}
              renderLeaf={(leaf) => renderLeaf(leaf, false)}
              draggingSplitId={draggingSplitId}
              onDraggingChange={setDraggingSplitId}
              onResize={(splitId, ratio) => onChangeLayout(setSplitRatio(root, splitId, ratio))}
              animateInitial={mountedRef.current}
            />
          </div>
        )}
      </AnimatePresence>
    </div>
  );
});

function SplitTreeNode({
  node,
  renderLeaf,
  draggingSplitId,
  onDraggingChange,
  onResize,
  animateInitial,
}: {
  node: LayoutNode;
  renderLeaf: (leaf: LeafNode) => React.ReactNode;
  draggingSplitId: string | null;
  onDraggingChange: (splitId: string | null) => void;
  onResize: (splitId: string, ratio: number) => void;
  animateInitial: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  if (node.type === "leaf") {
    return <>{renderLeaf(node)}</>;
  }

  const isHorizontal = node.direction === "horizontal";
  const isDragging = draggingSplitId === node.id;
  const anyDragging = draggingSplitId !== null;

  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;
    onDraggingChange(node.id);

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
      onDraggingChange(null);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const flexTransition =
    anyDragging || reduced ? { duration: 0 } : SPRING_LAYOUT;

  return (
    <div
      ref={containerRef}
      className={cn(
        "h-full w-full flex min-w-0 min-h-0",
        isHorizontal ? "flex-row" : "flex-col",
      )}
    >
      <motion.div
        initial={animateInitial && !reduced ? { flexGrow: Math.min(0.88, node.ratio + 0.25) } : false}
        animate={{ flexGrow: node.ratio }}
        transition={flexTransition}
        style={{ flexShrink: 1, flexBasis: "0%" }}
        className="min-w-0 min-h-0 overflow-hidden flex"
      >
        <SplitTreeNode
          node={node.a}
          renderLeaf={renderLeaf}
          draggingSplitId={draggingSplitId}
          onDraggingChange={onDraggingChange}
          onResize={onResize}
          animateInitial={animateInitial}
        />
      </motion.div>

      <div
        role="separator"
        aria-orientation={isHorizontal ? "vertical" : "horizontal"}
        aria-label={isHorizontal ? "Resize horizontal split" : "Resize vertical split"}
        onMouseDown={startDrag}
        onDoubleClick={() => onResize(node.id, 0.5)}
        title="Drag to resize · Double-click to reset"
        className={cn(
          "shrink-0 relative z-10 transition-colors duration-[90ms]",
          isHorizontal
            ? "w-[3px] cursor-col-resize hover:bg-strong"
            : "h-[3px] cursor-row-resize hover:bg-strong",
          isDragging ? "bg-brand/70" : "bg-subtle",
        )}
      />

      <motion.div
        initial={animateInitial && !reduced ? { flexGrow: 0.12 } : false}
        animate={{ flexGrow: 1 - node.ratio }}
        transition={flexTransition}
        style={{ flexShrink: 1, flexBasis: "0%" }}
        className="min-w-0 min-h-0 overflow-hidden flex"
      >
        <SplitTreeNode
          node={node.b}
          renderLeaf={renderLeaf}
          draggingSplitId={draggingSplitId}
          onDraggingChange={onDraggingChange}
          onResize={onResize}
          animateInitial={animateInitial}
        />
      </motion.div>
    </div>
  );
}
