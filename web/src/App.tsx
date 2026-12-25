import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MotionConfig } from "motion/react";
import { useCrewEvents } from "./api";
import { FirstRun } from "./components/FirstRun";
import { Sidebar } from "./components/Sidebar";
import { StatusBar } from "./components/StatusBar";
import { TitleBar } from "./components/TitleBar";
import { ToastStack } from "./components/ToastStack";
import { isMacPlatform, usePresence } from "./components/ui";
import { UnauthorizedScreen } from "./components/UnauthorizedScreen";
import { WorkspaceGrid } from "./components/WorkspaceGrid";
import {
  buildPresetLayout,
  closePane,
  findLeaf,
  listLeaves,
  loadCustomPresets,
  loadSavedLayout,
  makeLeaf,
  nextNodeId,
  saveCustomPresets,
  saveLayout,
  splitPane,
  updatePane,
  type BuiltinPresetId,
  type LayoutNode,
  type PaneConfig,
  type PaneKind,
  type SavedLayoutPreset,
} from "./layout";
import { crewStore, getBotSessions, shallowEqualObj, useCrewSelector } from "./store";
import type { ActiveView, Bot, CreateBotPayload, Run, Thread } from "./types";

const BotSettingsDrawer = lazy(() =>
  import("./components/BotSettingsDrawer").then((m) => ({ default: m.BotSettingsDrawer })),
);
const ChannelSettingsDrawer = lazy(() =>
  import("./components/ChannelSettingsDrawer").then((m) => ({ default: m.ChannelSettingsDrawer })),
);
const WhatsNewDialog = lazy(() =>
  import("./components/WhatsNewDialog").then((m) => ({ default: m.WhatsNewDialog })),
);
const CommandPalette = lazy(() =>
  import("./components/CommandPalette").then((m) => ({ default: m.CommandPalette })),
);
const InspectorPanel = lazy(() =>
  import("./components/inspector/InspectorPanel").then((m) => ({ default: m.InspectorPanel })),
);
const NewBotDialog = lazy(() =>
  import("./components/NewBotDialog").then((m) => ({ default: m.NewBotDialog })),
);
const NewChannelDialog = lazy(() =>
  import("./components/NewChannelDialog").then((m) => ({ default: m.NewChannelDialog })),
);
const RoutinesPage = lazy(() =>
  import("./pages/RoutinesPage").then((m) => ({ default: m.RoutinesPage })),
);
const SettingsPage = lazy(() =>
  import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);
const UsagePage = lazy(() => import("./pages/UsagePage").then((m) => ({ default: m.UsagePage })));
const LibraryPage = lazy(() => import("./pages/LibraryPage").then((m) => ({ default: m.LibraryPage })));
const SkillsPage = lazy(() =>
  import("./pages/SkillsPage").then((m) => ({ default: m.SkillsPage })),
);

function ViewFallback() {
  return (
    <div className="flex-1 flex items-center justify-center bg-app text-muted text-[12px]">
      Loading…
    </div>
  );
}

export function App() {
  // Subscribe ONLY to shell state — excludes messagesByThread & eventsByRunId so
  // streaming tokens never re-render App, Sidebar, TitleBar, StatusBar, or other panes.
  const state = useCrewSelector(
    (s) => ({
      token: s.token,
      unauthorized: s.unauthorized,
      bootLoading: s.bootLoading,
      sseStatus: s.sseStatus,
      version: s.version,
      providers: s.providers,
      bots: s.bots,
      threads: s.threads,
      routines: s.routines,
      skills: s.skills,
      runsById: s.runsById,
      unreadThreadIds: s.unreadThreadIds,
      toasts: s.toasts,
      themePreference: s.themePreference,
      sidebarOpen: s.sidebarOpen,
      sidebarWidth: s.sidebarWidth,
      inspectorOpen: s.inspectorOpen,
      focusedPaneId: s.focusedPaneId,
      maximizedPaneId: s.maximizedPaneId,
      commandPaletteOpen: s.commandPaletteOpen,
      pendingSplitRequest: s.pendingSplitRequest,
      update: s.update,
      whatsNew: s.whatsNew,
      approvalsById: s.approvalsById,
    }),
    shallowEqualObj,
  );
  const [activeView, setActiveView] = useState<ActiveView>({ kind: "empty" });

  // Binary split tree workspace state
  const [layout, setLayout] = useState<LayoutNode>(() => {
    return loadSavedLayout() ?? makeLeaf({ kind: "thread", threadId: null });
  });
  const [customPresets, setCustomPresets] = useState<SavedLayoutPreset[]>(() =>
    loadCustomPresets(),
  );

  const [newBotOpen, setNewBotOpen] = useState(false);
  const [newChannelOpen, setNewChannelOpen] = useState(false);
  const [settingsBotId, setSettingsBotId] = useState<string | null>(null);
  const [settingsChannelId, setSettingsChannelId] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Keep closing overlays mounted for a moment so their exit animations play.
  const palettePresent = usePresence(state.commandPaletteOpen, 260);
  const inspectorPresent = usePresence(state.inspectorOpen, 260);
  const newBotPresent = usePresence(newBotOpen, 180);
  const newChannelPresent = usePresence(newChannelOpen, 180);
  const botDrawerPresent = usePresence(Boolean(settingsBotId), 220);
  const channelDrawerPresent = usePresence(Boolean(settingsChannelId), 220);
  // Remember what the drawers last showed, so they can slide out with content.
  const lastSettingsBot = useRef<Bot | null>(null);
  const lastSettingsChannel = useRef<Thread | null>(null);
  const leaves = useMemo(() => listLeaves(layout), [layout]);
  const pendingApprovals = useMemo(() => Object.values(state.approvalsById), [state.approvalsById]);
  const paneCount = leaves.length;

  // Ensure focusedPaneId in store points to a valid leaf
  const activePaneId = useMemo(() => {
    if (state.focusedPaneId && findLeaf(layout, state.focusedPaneId)) {
      return state.focusedPaneId;
    }
    return leaves[0]?.id ?? "";
  }, [state.focusedPaneId, layout, leaves]);

  useEffect(() => {
    const recheck = () => {
      if (document.visibilityState === "visible") crewStore.refreshProvidersIfStale();
    };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, []);

  useEffect(() => {
    if (activePaneId && state.focusedPaneId !== activePaneId) {
      crewStore.setFocusedPaneId(activePaneId);
    }
  }, [activePaneId, state.focusedPaneId]);

  const focusedLeaf = useMemo(
    () => findLeaf(layout, activePaneId) ?? leaves[0] ?? null,
    [layout, activePaneId, leaves],
  );

  // Persist layout changes
  const handleChangeLayout = useCallback((next: LayoutNode) => {
    setLayout(next);
    saveLayout(next);
  }, []);

  const handleChangeActivePane = useCallback((paneId: string) => {
    crewStore.setFocusedPaneId(paneId);
  }, []);

  const handleSavePreset = useCallback(
    (name: string) => {
      const preset: SavedLayoutPreset = { id: nextNodeId("preset"), name, root: layout };
      const next = [...customPresets, preset];
      setCustomPresets(next);
      saveCustomPresets(next);
      crewStore.pushToast(`Saved layout "${name}"`, "success");
    },
    [layout, customPresets],
  );

  const handleDeletePreset = useCallback(
    (id: string) => {
      const next = customPresets.filter((p) => p.id !== id);
      setCustomPresets(next);
      saveCustomPresets(next);
    },
    [customPresets],
  );

  // Initial data fetch
  useEffect(() => {
    void crewStore.bootstrap();
  }, []);

  // Live SSE updates
  const sseHandlers = useMemo(
    () => ({
      onEvent: crewStore.handleBusEvent,
      onStatus: crewStore.setSseStatus,
    }),
    [],
  );
  useCrewEvents(state.token, !state.unauthorized && !state.bootLoading, sseHandlers);

  // Sync layout thread references and choose initial workspace view once data loads
  useEffect(() => {
    if (state.bootLoading || state.unauthorized) return;

    if (state.bots.length === 0) {
      if (activeView.kind === "thread") setActiveView({ kind: "empty" });
      return;
    }

    const firstBotSessions = getBotSessions(state.threads, state.bots[0].id);
    const firstThread =
      firstBotSessions[0] ??
      state.threads.find((t) => t.kind === "channel") ??
      state.threads[0];
    const defaultCwd = state.bots[0]?.workspace ?? "";

    const threadIds = new Set(state.threads.map((t) => t.id));
    let patched = layout;
    let changed = false;
    for (const leaf of leaves) {
      const needsThread =
        leaf.pane.kind === "thread" &&
        (!leaf.pane.threadId || !threadIds.has(leaf.pane.threadId));
      const needsCwd = !leaf.pane.cwd && Boolean(defaultCwd);
      if (needsThread || needsCwd) {
        patched = updatePane(patched, leaf.id, {
          ...(needsThread ? { threadId: firstThread?.id ?? null } : {}),
          ...(needsCwd ? { cwd: defaultCwd } : {}),
        });
        changed = true;
      }
    }
    if (changed) {
      handleChangeLayout(patched);
    }

    if (activeView.kind === "empty" && firstThread) {
      setActiveView({ kind: "thread", threadId: firstThread.id });
    }
  }, [
    state.bootLoading,
    state.unauthorized,
    state.bots,
    state.threads,
    activeView.kind,
    layout,
    leaves,
    handleChangeLayout,
  ]);

  const openThreadIds = useMemo(() => {
    const set = new Set<string>();
    for (const leaf of leaves) {
      if (leaf.pane.kind === "thread" && leaf.pane.threadId) {
        set.add(leaf.pane.threadId);
      }
    }
    return set;
  }, [leaves]);

  // Clear unread indicator when viewing a thread in workspace
  useEffect(() => {
    if (activeView.kind !== "thread") return;
    if (focusedLeaf?.pane.kind === "thread" && focusedLeaf.pane.threadId) {
      crewStore.markThreadRead(focusedLeaf.pane.threadId);
    }
  }, [activeView.kind, focusedLeaf, state.unreadThreadIds]);

  const { runningBotIds, failedBotIds } = useMemo(() => {
    const running = new Set<string>();
    const latestByBot = new Map<string, Run>();
    for (const run of Object.values(state.runsById)) {
      if (run.status === "queued" || run.status === "running") {
        running.add(run.botId);
      }
      const prev = latestByBot.get(run.botId);
      if (!prev || run.startedAt.localeCompare(prev.startedAt) > 0) {
        latestByBot.set(run.botId, run);
      }
    }
    const failed = new Set<string>();
    for (const [botId, run] of latestByBot) {
      if (!running.has(botId) && run.status === "failed") {
        failed.add(botId);
      }
    }
    return { runningBotIds: running, failedBotIds: failed };
  }, [state.runsById]);

  const focusedThreadId = useMemo(() => {
    if (activeView.kind !== "thread") return null;
    if (focusedLeaf?.pane.kind === "thread" && focusedLeaf.pane.threadId) {
      return focusedLeaf.pane.threadId;
    }
    const anyChat = leaves.find((l) => l.pane.kind === "thread" && l.pane.threadId);
    return anyChat?.pane.threadId ?? activeView.threadId ?? null;
  }, [activeView, focusedLeaf, leaves]);

  const focusedBot = useMemo(() => {
    if (!focusedThreadId) return state.bots[0] ?? null;
    const thread = state.threads.find((t) => t.id === focusedThreadId);
    if (thread?.kind === "dm" && thread.botIds[0]) {
      return state.bots.find((b) => b.id === thread.botIds[0]) ?? null;
    }
    if (thread?.kind === "channel" && thread.botIds[0]) {
      return state.bots.find((b) => b.id === thread.botIds[0]) ?? null;
    }
    return state.bots[0] ?? null;
  }, [focusedThreadId, state.threads, state.bots]);

  const focusedCwd =
    focusedLeaf?.pane.cwd || focusedBot?.workspace || state.bots[0]?.workspace || "";

  const openThreadInWorkspace = useCallback(
    (threadId: string, openInSplit = false) => {
      const thread = state.threads.find((t) => t.id === threadId);
      const dmBot =
        thread?.kind === "dm" ? state.bots.find((b) => b.id === thread.botIds[0]) : undefined;
      const cwd = thread?.worktreePath || dmBot?.workspace || state.bots[0]?.workspace || "";

      crewStore.markThreadRead(threadId);

      if (openInSplit && focusedLeaf) {
        const res = splitPane(layout, focusedLeaf.id, "horizontal", {
          kind: "thread",
          threadId,
          cwd,
        });
        crewStore.setMaximizedPaneId(null);
        handleChangeLayout(res.root);
        crewStore.setFocusedPaneId(res.newPaneId);
      } else if (focusedLeaf) {
        const next = updatePane(layout, focusedLeaf.id, {
          kind: "thread",
          threadId,
          ...(cwd ? { cwd } : {}),
        });
        handleChangeLayout(next);
      }
      setActiveView({ kind: "thread", threadId });
    },
    [state.threads, state.bots, focusedLeaf, layout, handleChangeLayout],
  );

  const handleCreateSession = useCallback(
    async (bot: Bot, opts?: { worktree?: boolean }) => {
      const session = await crewStore.createSession(bot.id, undefined, opts);
      if (session) {
        openThreadInWorkspace(session.id, false);
      }
    },
    [openThreadInWorkspace],
  );

  const handleDeleteSession = useCallback(
    async (session: Thread, bot: Bot) => {
      const siblings = getBotSessions(state.threads, bot.id).filter((t) => t.id !== session.id);
      const fallback = siblings[0] ?? null;
      const ok = await crewStore.deleteSession(session.id);
      if (!ok) return;

      // Redirect any panes pointing to the deleted session
      let patched = layout;
      let changed = false;
      for (const leaf of listLeaves(layout)) {
        if (leaf.pane.threadId === session.id) {
          patched = updatePane(patched, leaf.id, { threadId: fallback?.id ?? null });
          changed = true;
        }
      }
      if (changed) handleChangeLayout(patched);
      if (activeView.kind === "thread" && activeView.threadId === session.id && fallback) {
        setActiveView({ kind: "thread", threadId: fallback.id });
      }
    },
    [state.threads, layout, activeView, handleChangeLayout],
  );

  const handleSplitFocused = useCallback(
    (direction: "horizontal" | "vertical", kind?: PaneKind) => {
      if (!focusedLeaf) return;
      const currentKind = focusedLeaf.pane.kind;
      const nextKind: PaneKind =
        kind ??
        (currentKind === "thread"
          ? direction === "horizontal"
            ? "diff"
            : "terminal"
          : "thread");

      let nextThreadId = focusedLeaf.pane.threadId ?? state.threads[0]?.id ?? null;
      if (nextKind === "thread" && state.threads.length > 1) {
        const openIds = new Set(leaves.map((l) => l.pane.threadId).filter(Boolean));
        const other =
          state.threads.find((t) => !openIds.has(t.id)) ??
          state.threads.find((t) => t.id !== nextThreadId);
        if (other) nextThreadId = other.id;
      }

      const newPane: PaneConfig = {
        kind: nextKind,
        threadId:
          nextKind === "thread"
            ? nextThreadId
            : focusedLeaf.pane.threadId ?? state.threads[0]?.id ?? null,
        cwd: focusedCwd,
      };
      const res = splitPane(layout, focusedLeaf.id, direction, newPane);
      crewStore.setMaximizedPaneId(null);
      handleChangeLayout(res.root);
      crewStore.setFocusedPaneId(res.newPaneId);
      if (activeView.kind !== "thread") {
        setActiveView({
          kind: "thread",
          threadId: newPane.threadId ?? state.threads[0]?.id ?? "",
        });
      }
    },
    [focusedLeaf, state.threads, leaves, focusedCwd, layout, handleChangeLayout, activeView.kind],
  );

  // Fulfill split-pane requests emitted by child views (e.g., Message "Open diff")
  useEffect(() => {
    const req = state.pendingSplitRequest;
    if (!req) return;
    crewStore.consumeSplitRequest();
    if (!focusedLeaf) return;
    const newPane: PaneConfig = {
      kind: req.kind,
      threadId:
        req.threadId ?? focusedLeaf.pane.threadId ?? state.threads[0]?.id ?? null,
      cwd: req.cwd || focusedCwd,
      ...(req.focusPath ? { focusPath: req.focusPath } : {}),
    };
    const res = splitPane(layout, focusedLeaf.id, req.direction, newPane);
    crewStore.setMaximizedPaneId(null);
    handleChangeLayout(res.root);
    crewStore.setFocusedPaneId(res.newPaneId);
    if (activeView.kind !== "thread") {
      setActiveView({
        kind: "thread",
        threadId: newPane.threadId ?? state.threads[0]?.id ?? "",
      });
    }
  }, [
    state.pendingSplitRequest,
    state.threads,
    focusedLeaf,
    focusedCwd,
    layout,
    handleChangeLayout,
    activeView.kind,
  ]);

  const handleCloseFocusedPane = useCallback(() => {
    if (paneCount <= 1 || !focusedLeaf) return;
    const next = closePane(layout, focusedLeaf.id);
    if (state.maximizedPaneId === focusedLeaf.id) {
      crewStore.setMaximizedPaneId(null);
    }
    handleChangeLayout(next);
    const remaining = listLeaves(next);
    if (remaining[0]) crewStore.setFocusedPaneId(remaining[0].id);
  }, [paneCount, focusedLeaf, layout, state.maximizedPaneId, handleChangeLayout]);

  const handleToggleMaximize = useCallback(() => {
    if (!focusedLeaf) return;
    if (state.maximizedPaneId === focusedLeaf.id) {
      crewStore.setMaximizedPaneId(null);
    } else if (paneCount > 1) {
      crewStore.setMaximizedPaneId(focusedLeaf.id);
    }
  }, [focusedLeaf, state.maximizedPaneId, paneCount]);

  const handleApplyPreset = useCallback(
    (presetId: BuiltinPresetId) => {
      const primaryThreadId = focusedLeaf?.pane.threadId ?? state.threads[0]?.id ?? null;
      const secondaryThreadId =
        state.threads.find((t) => t.id !== primaryThreadId)?.id ?? primaryThreadId;
      const built = buildPresetLayout(presetId, {
        primaryThreadId,
        secondaryThreadId,
        cwd: focusedCwd,
      });
      crewStore.setMaximizedPaneId(null);
      handleChangeLayout(built.root);
      crewStore.setFocusedPaneId(built.activePaneId);
      if (primaryThreadId) setActiveView({ kind: "thread", threadId: primaryThreadId });
    },
    [focusedLeaf, state.threads, focusedCwd, handleChangeLayout],
  );

  const handleApplyCustomPreset = useCallback(
    (preset: SavedLayoutPreset) => {
      crewStore.setMaximizedPaneId(null);
      handleChangeLayout(preset.root);
      const first = listLeaves(preset.root)[0];
      if (first) {
        crewStore.setFocusedPaneId(first.id);
        if (first.pane.threadId) setActiveView({ kind: "thread", threadId: first.pane.threadId });
      }
    },
    [handleChangeLayout],
  );

  const handleResetLayout = useCallback(() => {
    handleApplyPreset("single");
    crewStore.pushToast("Workspace layout reset", "info");
  }, [handleApplyPreset]);

  const handleCreateBot = async (payload: CreateBotPayload) => {
    const res = await crewStore.createBot(payload);
    if (res) {
      setNewBotOpen(false);
      if (res.dmThread) {
        openThreadInWorkspace(res.dmThread.id, false);
      }
    }
  };

  const handleCreateChannel = async (name: string, botIds: string[]) => {
    const thread = await crewStore.createChannel(name, botIds);
    if (thread) {
      setNewChannelOpen(false);
      openThreadInWorkspace(thread.id, false);
    }
  };

  // ---- Global Keyboard Shortcuts (docs/UI.md) ------------------------------
  useEffect(() => {
    const mac = isMacPlatform();

    const onKeyDown = (e: KeyboardEvent) => {
      if (state.unauthorized || state.bootLoading) return;

      const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      const key = e.key.toLowerCase();

      // ⌘K — Command Palette
      if (mod && !e.shiftKey && !e.altKey && key === "k") {
        e.preventDefault();
        crewStore.toggleCommandPalette();
        return;
      }

      // Skip other workspace shortcuts while command palette or modal dialog is open
      const modalOpen =
        state.commandPaletteOpen ||
        newBotOpen ||
        newChannelOpen ||
        Boolean(settingsBotId) ||
        Boolean(settingsChannelId);
      if (modalOpen) return;

      // ⌘B — Toggle sidebar
      if (mod && !e.shiftKey && !e.altKey && key === "b") {
        e.preventDefault();
        crewStore.toggleSidebar();
        return;
      }

      // ⌘I — Toggle inspector
      if (mod && !e.shiftKey && !e.altKey && key === "i") {
        e.preventDefault();
        crewStore.toggleInspector();
        return;
      }

      // ⌘N — New session with focused bot
      if (mod && !e.shiftKey && !e.altKey && key === "n") {
        const target = focusedBot ?? state.bots[0];
        if (target) {
          e.preventDefault();
          void handleCreateSession(target);
        }
        return;
      }

      // ⌘\ and ⌘⇧\ — Split right / split down
      if (mod && !e.altKey && (e.key === "\\" || e.code === "Backslash")) {
        e.preventDefault();
        handleSplitFocused(e.shiftKey ? "vertical" : "horizontal");
        return;
      }

      // ⌘W (and ⌘⇧W) — Close focused pane (never the last one)
      if (mod && !e.altKey && key === "w" && activeView.kind === "thread" && paneCount > 1) {
        e.preventDefault();
        handleCloseFocusedPane();
        return;
      }

      // ⌘⇧M — Maximize/restore focused pane
      if (mod && e.shiftKey && !e.altKey && key === "m" && activeView.kind === "thread") {
        e.preventDefault();
        handleToggleMaximize();
        return;
      }

      // ⌘1–⌘9 — Focus pane N
      if (mod && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key) && activeView.kind === "thread") {
        const idx = Number.parseInt(e.key, 10) - 1;
        const targetLeaf = leaves[idx];
        if (targetLeaf) {
          e.preventDefault();
          crewStore.setFocusedPaneId(targetLeaf.id);
          if (state.maximizedPaneId && state.maximizedPaneId !== targetLeaf.id) {
            crewStore.setMaximizedPaneId(targetLeaf.id);
          }
        }
        return;
      }

      // Esc — Stop running reply in focused chat when composer is empty
      if (e.key === "Escape" && !e.defaultPrevented && activeView.kind === "thread") {
        const activeEl = document.activeElement;
        if (
          activeEl instanceof HTMLInputElement ||
          activeEl instanceof HTMLTextAreaElement
        ) {
          if (activeEl.value.trim().length > 0) return;
        }
        if (focusedThreadId) {
          const runningInFocused = Object.values(state.runsById).find(
            (r) =>
              r.threadId === focusedThreadId &&
              (r.status === "running" || r.status === "queued"),
          );
          if (runningInFocused) {
            e.preventDefault();
            void crewStore.cancelRun(runningInFocused.id);
          }
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    state.unauthorized,
    state.bootLoading,
    state.commandPaletteOpen,
    state.bots,
    state.runsById,
    state.maximizedPaneId,
    newBotOpen,
    newChannelOpen,
    settingsBotId,
    settingsChannelId,
    focusedBot,
    focusedThreadId,
    activeView.kind,
    paneCount,
    leaves,
    handleCreateSession,
    handleSplitFocused,
    handleCloseFocusedPane,
    handleToggleMaximize,
  ]);

  if (state.unauthorized) {
    return (
      <MotionConfig reducedMotion="user">
        <UnauthorizedScreen onSubmitToken={(t) => void crewStore.applyManualToken(t)} />
        <ToastStack toasts={state.toasts} onDismiss={(id) => crewStore.dismissToast(id)} />
      </MotionConfig>
    );
  }

  if (state.bootLoading) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="h-full flex items-center justify-center bg-app text-muted text-ui">
          Connecting to crewbase…
        </div>
      </MotionConfig>
    );
  }

  const sidebarActiveView: ActiveView =
    activeView.kind === "thread" && focusedLeaf?.pane.kind === "thread" && focusedLeaf.pane.threadId
      ? { kind: "thread", threadId: focusedLeaf.pane.threadId }
      : activeView;

  const settingsBot = settingsBotId
    ? state.bots.find((b) => b.id === settingsBotId) ?? null
    : null;

  const settingsChannel = settingsChannelId
    ? state.threads.find((t) => t.id === settingsChannelId && t.kind === "channel") ?? null
    : null;
  if (settingsBot) lastSettingsBot.current = settingsBot;
  if (settingsChannel) lastSettingsChannel.current = settingsChannel;
  const drawerBot = settingsBot ?? (botDrawerPresent ? lastSettingsBot.current : null);
  const drawerChannel =
    settingsChannel ?? (channelDrawerPresent ? lastSettingsChannel.current : null);

  return (
    <MotionConfig reducedMotion="user">
      <div className="h-full w-full flex flex-col bg-app text-primary overflow-hidden">
        {/* Top Title Bar (38px, drag region, macOS traffic-light safe) */}
        <TitleBar
          activeView={activeView}
          focusedLeaf={focusedLeaf}
          bots={state.bots}
          threads={state.threads}
          runningBotIds={runningBotIds}
          failedBotIds={failedBotIds}
          sidebarOpen={state.sidebarOpen}
          inspectorOpen={state.inspectorOpen}
          customPresets={customPresets}
          onToggleSidebar={() => crewStore.toggleSidebar()}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onToggleInspector={() => crewStore.toggleInspector()}
          onOpenPalette={() => crewStore.setCommandPaletteOpen(true)}
          onApplyPreset={handleApplyPreset}
          onApplyCustomPreset={handleApplyCustomPreset}
          onSavePreset={handleSavePreset}
          onDeletePreset={handleDeletePreset}
          onSplitRight={() => handleSplitFocused("horizontal")}
          onSplitDown={() => handleSplitFocused("vertical")}
          onResetLayout={handleResetLayout}
        />

        {/* Middle Workbench: Sidebar | Workspace / Page | Inspector */}
        <div className="flex-1 flex min-h-0 min-w-0 overflow-hidden">
          <Sidebar
            open={state.sidebarOpen}
            width={state.sidebarWidth}
            mobileOpen={mobileSidebarOpen}
            bots={state.bots}
            threads={state.threads}
            routines={state.routines}
            skills={state.skills}
            runningBotIds={runningBotIds}
            failedBotIds={failedBotIds}
            unreadThreadIds={state.unreadThreadIds}
            openThreadIds={activeView.kind === "thread" ? openThreadIds : undefined}
            activeView={sidebarActiveView}
            onWidthChange={(w) => crewStore.setSidebarWidth(w)}
            onCloseMobile={() => setMobileSidebarOpen(false)}
            onSelectThread={openThreadInWorkspace}
            onCreateSession={(bot) => void handleCreateSession(bot)}
            onDeleteSession={(session, bot) => void handleDeleteSession(session, bot)}
            onOpenNewBot={() => setNewBotOpen(true)}
            onOpenNewChannel={() => setNewChannelOpen(true)}
            onOpenBotSettings={(bot) => setSettingsBotId(bot.id)}
            onOpenChannelSettings={(thread) => setSettingsChannelId(thread.id)}
            onSelectNav={(kind) => setActiveView({ kind })}
          />

          <main className="flex-1 flex flex-col min-w-0 min-h-0 h-full overflow-hidden bg-app">
            {activeView.kind === "thread" ? (
              <WorkspaceGrid
                root={layout}
                activePaneId={focusedLeaf?.id ?? activePaneId}
                maximizedPaneId={state.maximizedPaneId}
                bots={state.bots}
                threads={state.threads}
                skills={state.skills}
                runningBotIds={runningBotIds}
                failedBotIds={failedBotIds}
                onChangeLayout={handleChangeLayout}
                onChangeActivePane={handleChangeActivePane}
                onChangeMaximizedPane={(id) => crewStore.setMaximizedPaneId(id)}
                onCreateSession={(bot, opts) => void handleCreateSession(bot, opts)}
                onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
                onOpenBotSettings={(bot) => setSettingsBotId(bot.id)}
                onOpenChannelSettings={(thread) => setSettingsChannelId(thread.id)}
              />
            ) : activeView.kind === "routines" ? (
              <Suspense fallback={<ViewFallback />}>
                <RoutinesPage
                  routines={state.routines}
                  bots={state.bots}
                  threads={state.threads}
                  skills={state.skills}
                  onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
                  onSelectThread={(threadId) => openThreadInWorkspace(threadId, false)}
                />
              </Suspense>
            ) : activeView.kind === "skills" ? (
              <Suspense fallback={<ViewFallback />}>
                <SkillsPage
                  skills={state.skills}
                  onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
                />
              </Suspense>
            ) : activeView.kind === "usage" ? (
              <Suspense fallback={<ViewFallback />}>
                <UsagePage onOpenMobileSidebar={() => setMobileSidebarOpen(true)} />
              </Suspense>
            ) : activeView.kind === "library" ? (
              <Suspense fallback={<ViewFallback />}>
                <LibraryPage
                  bots={state.bots}
                  onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
                  onSelectThread={(threadId) => openThreadInWorkspace(threadId, false)}
                />
              </Suspense>
            ) : activeView.kind === "settings" ? (
              <Suspense fallback={<ViewFallback />}>
                <SettingsPage
                  providers={state.providers}
                  bots={state.bots}
                  threads={state.threads}
                  routines={state.routines}
                  skills={state.skills}
                  sseStatus={state.sseStatus}
                  onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
                />
              </Suspense>
            ) : (
              <FirstRun
                providers={state.providers}
                onCreate={(payload) => crewStore.createBot(payload)}
                onOpenThread={(threadId) => openThreadInWorkspace(threadId, false)}
                onSetUpManually={() => setNewBotOpen(true)}
              />
            )}
          </main>

          {inspectorPresent && (
            <Suspense fallback={null}>
              <InspectorPanel
                open={state.inspectorOpen}
                threadId={focusedThreadId}
                onClose={() => crewStore.setInspectorOpen(false)}
                onOpenBotSettings={(bot) => setSettingsBotId(bot.id)}
              />
            </Suspense>
          )}
        </div>

        {/* Bottom Status Bar (24px) */}
        <StatusBar
          sseStatus={state.sseStatus}
          runsById={state.runsById}
          bots={state.bots}
          threads={state.threads}
          routines={state.routines}
          providers={state.providers}
          approvals={pendingApprovals}
          version={state.version}
          update={state.update}
          onOpenUpdate={() => crewStore.openUpdateNotes()}
          onSelectThread={(threadId) => openThreadInWorkspace(threadId, false)}
          onOpenRoutines={() => setActiveView({ kind: "routines" })}
          onOpenSettings={() => setActiveView({ kind: "settings" })}
        />

        {/* Lazy-loaded Command Palette & Dialogs/Drawers */}
        {palettePresent && (
          <Suspense fallback={null}>
            <CommandPalette
              open={state.commandPaletteOpen}
              onClose={() => crewStore.setCommandPaletteOpen(false)}
              bots={state.bots}
              threads={state.threads}
              routines={state.routines}
              customPresets={customPresets}
              focusedBot={focusedBot}
              focusedCwd={focusedCwd}
              paneCount={paneCount}
              isMaximized={Boolean(state.maximizedPaneId)}
              sidebarOpen={state.sidebarOpen}
              inspectorOpen={state.inspectorOpen}
              themePreference={state.themePreference}
              onSelectThread={openThreadInWorkspace}
              onSelectNav={(kind) => setActiveView({ kind })}
              onOpenViewSplit={(kind) =>
                handleSplitFocused(kind === "terminal" ? "vertical" : "horizontal", kind)
              }
              onApplyPreset={handleApplyPreset}
              onApplyCustomPreset={handleApplyCustomPreset}
              onSplitRight={() => handleSplitFocused("horizontal")}
              onSplitDown={() => handleSplitFocused("vertical")}
              onToggleMaximize={handleToggleMaximize}
              onClosePane={handleCloseFocusedPane}
              onCreateBot={() => setNewBotOpen(true)}
              onCreateSession={(bot) => void handleCreateSession(bot)}
              onCreateChannel={() => setNewChannelOpen(true)}
              onCreateRoutine={() => setActiveView({ kind: "routines" })}
              onCreateSkill={() => setActiveView({ kind: "skills" })}
              onRunRoutine={(id) => void crewStore.runRoutineNow(id)}
              onSelectTheme={(pref) => crewStore.setTheme(pref)}
              onToggleSidebar={() => crewStore.toggleSidebar()}
              onToggleInspector={() => crewStore.toggleInspector()}
            />
          </Suspense>
        )}

        {newBotPresent && (
          <Suspense fallback={null}>
            <NewBotDialog
              open={newBotOpen}
              onClose={() => setNewBotOpen(false)}
              providers={state.providers}
              skills={state.skills}
              onCreate={handleCreateBot}
            />
          </Suspense>
        )}

        {newChannelPresent && (
          <Suspense fallback={null}>
            <NewChannelDialog
              open={newChannelOpen}
              onClose={() => setNewChannelOpen(false)}
              bots={state.bots}
              onCreate={handleCreateChannel}
            />
          </Suspense>
        )}

        {drawerBot && (
          <Suspense fallback={null}>
            <BotSettingsDrawer
              bot={drawerBot}
              open={Boolean(settingsBot)}
              onClose={() => setSettingsBotId(null)}
              providers={state.providers}
              skills={state.skills}
              onDeleted={() => {
                setSettingsBotId(null);
              }}
            />
          </Suspense>
        )}

        {drawerChannel && (
          <Suspense fallback={null}>
            <ChannelSettingsDrawer
              thread={drawerChannel}
              open={Boolean(settingsChannel)}
              bots={state.bots}
              onClose={() => setSettingsChannelId(null)}
              onDeleted={() => {
                setSettingsChannelId(null);
              }}
            />
          </Suspense>
        )}

        {state.whatsNew && (
          <Suspense fallback={null}>
            <WhatsNewDialog
              whatsNew={state.whatsNew}
              current={state.version}
              onClose={() => crewStore.closeWhatsNew()}
            />
          </Suspense>
        )}

        <ToastStack toasts={state.toasts} onDismiss={(id) => crewStore.dismissToast(id)} />
      </div>
    </MotionConfig>
  );
}
