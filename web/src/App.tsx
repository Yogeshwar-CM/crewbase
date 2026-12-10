import { useCallback, useEffect, useMemo, useState } from "react";
import { useCrewEvents } from "./api";
import { BotSettingsDrawer } from "./components/BotSettingsDrawer";
import { ChannelSettingsDrawer } from "./components/ChannelSettingsDrawer";
import { EmptyCrewState } from "./components/EmptyCrewState";
import { MenuIcon } from "./components/Icons";
import { NewBotDialog } from "./components/NewBotDialog";
import { NewChannelDialog } from "./components/NewChannelDialog";
import { Sidebar } from "./components/Sidebar";
import { ToastStack } from "./components/ToastStack";
import { UnauthorizedScreen } from "./components/UnauthorizedScreen";
import { WorkspaceGrid } from "./components/WorkspaceGrid";
import {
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
  type LayoutNode,
  type SavedLayoutPreset,
} from "./layout";
import { RoutinesPage } from "./pages/RoutinesPage";
import { SettingsPage } from "./pages/SettingsPage";
import { SkillsPage } from "./pages/SkillsPage";
import { crewStore, useCrewStore } from "./store";
import type { ActiveView, Bot, CreateBotPayload, Thread } from "./types";

function findDmThread(threads: Thread[], botId: string): Thread | undefined {
  return threads.find((t) => t.kind === "dm" && t.botIds.length === 1 && t.botIds[0] === botId);
}

export function App() {
  const state = useCrewStore();
  const [activeView, setActiveView] = useState<ActiveView>({ kind: "empty" });

  // Herdr-style binary split tree workspace state
  const [layout, setLayout] = useState<LayoutNode>(() => {
    return loadSavedLayout() ?? makeLeaf({ kind: "thread", threadId: null });
  });
  const [activePaneId, setActivePaneId] = useState<string>(() => listLeaves(layout)[0]?.id ?? "");
  const [customPresets, setCustomPresets] = useState<SavedLayoutPreset[]>(() => loadCustomPresets());

  const [newBotOpen, setNewBotOpen] = useState(false);
  const [newChannelOpen, setNewChannelOpen] = useState(false);
  const [settingsBotId, setSettingsBotId] = useState<string | null>(null);
  const [settingsChannelId, setSettingsChannelId] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Persist layout changes
  const handleChangeLayout = useCallback((next: LayoutNode) => {
    setLayout(next);
    saveLayout(next);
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

    const firstThread =
      state.threads.find((t) => t.kind === "channel") ??
      findDmThread(state.threads, state.bots[0].id) ??
      state.threads[0];
    const defaultCwd = state.bots[0]?.workspace ?? "";

    // Ensure every leaf has valid threadId / cwd
    const leaves = listLeaves(layout);
    const threadIds = new Set(state.threads.map((t) => t.id));
    let patched = layout;
    let changed = false;
    for (const leaf of leaves) {
      const needsThread =
        leaf.pane.kind === "thread" && (!leaf.pane.threadId || !threadIds.has(leaf.pane.threadId));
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

    if (!findLeaf(patched, activePaneId) && leaves[0]) {
      setActivePaneId(leaves[0].id);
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
    activePaneId,
    handleChangeLayout,
  ]);

  // Keep activeView.threadId aligned with the focused pane's thread when in workspace mode
  const focusedLeaf = useMemo(() => findLeaf(layout, activePaneId) ?? listLeaves(layout)[0] ?? null, [layout, activePaneId]);
  const openThreadIds = useMemo(() => {
    const set = new Set<string>();
    for (const leaf of listLeaves(layout)) {
      if (leaf.pane.kind === "thread" && leaf.pane.threadId) {
        set.add(leaf.pane.threadId);
      }
    }
    return set;
  }, [layout]);

  const runningBotIds = useMemo(() => {
    const set = new Set<string>();
    for (const run of Object.values(state.runsById)) {
      if (run.status === "queued" || run.status === "running") {
        set.add(run.botId);
      }
    }
    return set;
  }, [state.runsById]);

  const openThreadInWorkspace = useCallback(
    (threadId: string, openInSplit = false) => {
      const thread = state.threads.find((t) => t.id === threadId);
      const dmBot = thread?.kind === "dm" ? state.bots.find((b) => b.id === thread.botIds[0]) : undefined;
      const cwd = dmBot?.workspace || state.bots[0]?.workspace || "";

      if (openInSplit && focusedLeaf) {
        const res = splitPane(layout, focusedLeaf.id, "horizontal", {
          kind: "thread",
          threadId,
          cwd,
        });
        handleChangeLayout(res.root);
        setActivePaneId(res.newPaneId);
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

  const handleSelectBotDm = useCallback(
    (bot: Bot, openInSplit = false) => {
      const dm = findDmThread(state.threads, bot.id);
      if (dm) {
        openThreadInWorkspace(dm.id, openInSplit);
      } else {
        crewStore.pushToast(`No DM thread found for @${bot.handle}`, "error");
      }
    },
    [state.threads, openThreadInWorkspace],
  );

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

  if (state.unauthorized) {
    return (
      <>
        <UnauthorizedScreen onSubmitToken={(t) => void crewStore.applyManualToken(t)} />
        <ToastStack toasts={state.toasts} onDismiss={(id) => crewStore.dismissToast(id)} />
      </>
    );
  }

  if (state.bootLoading) {
    return (
      <div className="h-full flex items-center justify-center bg-app text-fg-muted text-sm">
        Connecting to crewbase…
      </div>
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

  return (
    <div className="h-full flex bg-app text-fg overflow-hidden">
      <Sidebar
        bots={state.bots}
        threads={state.threads}
        routines={state.routines}
        skills={state.skills}
        runningBotIds={runningBotIds}
        openThreadIds={activeView.kind === "thread" ? openThreadIds : undefined}
        activeView={sidebarActiveView}
        sseStatus={state.sseStatus}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onSelectBotDm={handleSelectBotDm}
        onSelectThread={openThreadInWorkspace}
        onOpenNewBot={() => setNewBotOpen(true)}
        onOpenNewChannel={() => setNewChannelOpen(true)}
        onSelectNav={(kind) => setActiveView({ kind })}
      />

      <main className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {activeView.kind === "thread" ? (
          <WorkspaceGrid
            root={layout}
            activePaneId={focusedLeaf?.id ?? activePaneId}
            customPresets={customPresets}
            bots={state.bots}
            threads={state.threads}
            skills={state.skills}
            messagesByThread={state.messagesByThread}
            loadingThreads={state.loadingThreads}
            runsById={state.runsById}
            eventsByRunId={state.eventsByRunId}
            fetchedRunDetails={state.fetchedRunDetails}
            onChangeLayout={handleChangeLayout}
            onChangeActivePane={setActivePaneId}
            onSavePreset={handleSavePreset}
            onDeletePreset={handleDeletePreset}
            onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
            onOpenBotSettings={(bot) => setSettingsBotId(bot.id)}
            onOpenChannelSettings={(thread) => setSettingsChannelId(thread.id)}
          />
        ) : activeView.kind === "routines" ? (
          <RoutinesPage
            routines={state.routines}
            bots={state.bots}
            threads={state.threads}
            skills={state.skills}
            onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
            onSelectThread={(threadId) => openThreadInWorkspace(threadId, false)}
          />
        ) : activeView.kind === "skills" ? (
          <SkillsPage
            skills={state.skills}
            onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          />
        ) : activeView.kind === "settings" ? (
          <SettingsPage
            providers={state.providers}
            bots={state.bots}
            threads={state.threads}
            routines={state.routines}
            skills={state.skills}
            sseStatus={state.sseStatus}
            onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          />
        ) : (
          <div className="flex-1 flex flex-col min-h-0">
            <header className="md:hidden h-12 px-4 flex items-center border-b border-border-subtle shrink-0">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                className="p-1.5 -ml-1.5 rounded-md text-fg-muted hover:text-fg hover:bg-hover"
                aria-label="Open sidebar"
              >
                <MenuIcon className="w-4 h-4" />
              </button>
              <span className="ml-2 text-sm font-semibold text-fg">crewbase</span>
            </header>
            <EmptyCrewState
              providers={state.providers}
              onCreateBot={() => setNewBotOpen(true)}
            />
          </div>
        )}
      </main>

      <NewBotDialog
        open={newBotOpen}
        onClose={() => setNewBotOpen(false)}
        providers={state.providers}
        skills={state.skills}
        onCreate={handleCreateBot}
      />

      <NewChannelDialog
        open={newChannelOpen}
        onClose={() => setNewChannelOpen(false)}
        bots={state.bots}
        onCreate={handleCreateChannel}
      />

      <BotSettingsDrawer
        bot={settingsBot}
        onClose={() => setSettingsBotId(null)}
        providers={state.providers}
        skills={state.skills}
        onDeleted={() => {
          setSettingsBotId(null);
        }}
      />

      <ChannelSettingsDrawer
        thread={settingsChannel}
        bots={state.bots}
        onClose={() => setSettingsChannelId(null)}
        onDeleted={() => {
          setSettingsChannelId(null);
        }}
      />

      <ToastStack toasts={state.toasts} onDismiss={(id) => crewStore.dismissToast(id)} />
    </div>
  );
}
