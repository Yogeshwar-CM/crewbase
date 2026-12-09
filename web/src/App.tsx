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
import { RoutinesPage } from "./pages/RoutinesPage";
import { SettingsPage } from "./pages/SettingsPage";
import { SkillsPage } from "./pages/SkillsPage";
import { ThreadView } from "./pages/ThreadView";
import { crewStore, useCrewStore } from "./store";
import type { ActiveView, Bot, CreateBotPayload, Thread } from "./types";

function findDmThread(threads: Thread[], botId: string): Thread | undefined {
  return threads.find((t) => t.kind === "dm" && t.botIds.length === 1 && t.botIds[0] === botId);
}

export function App() {
  const state = useCrewStore();
  const [activeView, setActiveView] = useState<ActiveView>({ kind: "empty" });
  const [newBotOpen, setNewBotOpen] = useState(false);
  const [newChannelOpen, setNewChannelOpen] = useState(false);
  const [settingsBotId, setSettingsBotId] = useState<string | null>(null);
  const [settingsChannelId, setSettingsChannelId] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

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

  // Choose an initial view once data loads, or recover if the active thread disappears
  useEffect(() => {
    if (state.bootLoading || state.unauthorized) return;

    if (activeView.kind === "thread") {
      const exists = state.threads.some((t) => t.id === activeView.threadId);
      if (exists) return;
      const fallback = state.threads[0];
      setActiveView(fallback ? { kind: "thread", threadId: fallback.id } : { kind: "empty" });
      return;
    }

    if (activeView.kind === "empty" && state.bots.length > 0) {
      const firstDm = findDmThread(state.threads, state.bots[0].id) ?? state.threads[0];
      if (firstDm) {
        setActiveView({ kind: "thread", threadId: firstDm.id });
      }
    }
  }, [state.bootLoading, state.unauthorized, state.bots, state.threads, activeView]);

  const runningBotIds = useMemo(() => {
    const set = new Set<string>();
    for (const run of Object.values(state.runsById)) {
      if (run.status === "queued" || run.status === "running") {
        set.add(run.botId);
      }
    }
    return set;
  }, [state.runsById]);

  const handleSelectBotDm = useCallback(
    (bot: Bot) => {
      const dm = findDmThread(state.threads, bot.id);
      if (dm) {
        setActiveView({ kind: "thread", threadId: dm.id });
      } else {
        crewStore.pushToast(`No DM thread found for @${bot.handle}`, "error");
      }
    },
    [state.threads],
  );

  const handleCreateBot = async (payload: CreateBotPayload) => {
    const res = await crewStore.createBot(payload);
    if (res) {
      setNewBotOpen(false);
      if (res.dmThread) {
        setActiveView({ kind: "thread", threadId: res.dmThread.id });
      }
    }
  };

  const handleCreateChannel = async (name: string, botIds: string[]) => {
    const thread = await crewStore.createChannel(name, botIds);
    if (thread) {
      setNewChannelOpen(false);
      setActiveView({ kind: "thread", threadId: thread.id });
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

  const activeThread =
    activeView.kind === "thread"
      ? state.threads.find((t) => t.id === activeView.threadId) ?? null
      : null;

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
        activeView={activeView}
        sseStatus={state.sseStatus}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onSelectBotDm={handleSelectBotDm}
        onSelectThread={(threadId) => setActiveView({ kind: "thread", threadId })}
        onOpenNewBot={() => setNewBotOpen(true)}
        onOpenNewChannel={() => setNewChannelOpen(true)}
        onSelectNav={(kind) => setActiveView({ kind })}
      />

      <main className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {activeView.kind === "thread" && activeThread ? (
          <ThreadView
            thread={activeThread}
            bots={state.bots}
            skills={state.skills}
            messages={state.messagesByThread[activeThread.id] ?? []}
            loading={Boolean(state.loadingThreads[activeThread.id])}
            runsById={state.runsById}
            eventsByRunId={state.eventsByRunId}
            fetchedRunDetails={state.fetchedRunDetails}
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
            onSelectThread={(threadId) => setActiveView({ kind: "thread", threadId })}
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
