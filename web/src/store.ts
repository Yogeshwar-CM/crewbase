import { useSyncExternalStore } from "react";
import { api, ApiError, getToken, setOnUnauthorized, setToken, type SseStatus } from "./api";
import type {
  Bot,
  BusEvent,
  CreateBotPayload,
  CreateRoutinePayload,
  CrewEvent,
  Message,
  ProviderInfo,
  RoutineView,
  Run,
  Skill,
  Thread,
  Toast,
  UpdateBotPayload,
  UpdateRoutinePayload,
} from "./types";

export interface AppState {
  token: string | null;
  unauthorized: boolean;
  bootLoading: boolean;
  sseStatus: SseStatus;
  providers: ProviderInfo[];
  bots: Bot[];
  threads: Thread[];
  routines: RoutineView[];
  skills: Skill[];
  messagesByThread: Record<string, Message[]>;
  loadedThreads: Record<string, boolean>;
  loadingThreads: Record<string, boolean>;
  runsById: Record<string, Run>;
  eventsByRunId: Record<string, CrewEvent[]>;
  fetchedRunDetails: Record<string, boolean>;
  fetchingRunDetails: Record<string, boolean>;
  toasts: Toast[];
}

type Listener = () => void;

class CrewStore {
  private state: AppState = {
    token: getToken(),
    unauthorized: !getToken(),
    bootLoading: Boolean(getToken()),
    sseStatus: "disconnected",
    providers: [],
    bots: [],
    threads: [],
    routines: [],
    skills: [],
    messagesByThread: {},
    loadedThreads: {},
    loadingThreads: {},
    runsById: {},
    eventsByRunId: {},
    fetchedRunDetails: {},
    fetchingRunDetails: {},
    toasts: [],
  };

  private listeners = new Set<Listener>();
  private toastTimers = new Map<string, number>();
  private refreshTimers = new Map<string, number>();

  constructor() {
    setOnUnauthorized(() => {
      this.setState({ unauthorized: true, bootLoading: false, sseStatus: "disconnected" });
    });
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): AppState => this.state;

  private setState(patch: Partial<AppState> | ((prev: AppState) => AppState)): void {
    this.state = typeof patch === "function" ? patch(this.state) : { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  // ---- Toasts --------------------------------------------------------------

  pushToast(message: string, tone: Toast["tone"] = "error"): void {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this.setState((prev) => ({
      ...prev,
      toasts: [...prev.toasts.slice(-4), { id, message, tone }],
    }));
    const timer = window.setTimeout(() => this.dismissToast(id), tone === "error" ? 6000 : 3500);
    this.toastTimers.set(id, timer);
  }

  dismissToast(id: string): void {
    const timer = this.toastTimers.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      this.toastTimers.delete(id);
    }
    this.setState((prev) => ({
      ...prev,
      toasts: prev.toasts.filter((t) => t.id !== id),
    }));
  }

  handleError(err: unknown, fallback = "Something went wrong"): void {
    if (err instanceof ApiError) {
      if (err.status === 401) return;
      this.pushToast(err.message, "error");
      return;
    }
    this.pushToast(err instanceof Error ? err.message : fallback, "error");
  }

  // ---- Auth & Bootstrap ----------------------------------------------------

  applyManualToken(token: string): Promise<void> {
    setToken(token);
    this.setState({ token: getToken(), unauthorized: !getToken() });
    return this.bootstrap();
  }

  signOut(): void {
    setToken(null);
    this.setState({
      token: null,
      unauthorized: true,
      bootLoading: false,
      sseStatus: "disconnected",
    });
  }

  setSseStatus = (sseStatus: SseStatus): void => {
    if (this.state.sseStatus === sseStatus) return;
    this.setState({ sseStatus });
  };

  async bootstrap(): Promise<void> {
    const token = getToken();
    if (!token) {
      this.setState({ token: null, unauthorized: true, bootLoading: false });
      return;
    }
    this.setState({ token, unauthorized: false, bootLoading: true });
    try {
      const [providers, bots, threads, routines, skills] = await Promise.all([
        api.getProviders(),
        api.listBots(),
        api.listThreads(),
        api.listRoutines(),
        api.listSkills(),
      ]);
      this.setState({
        providers,
        bots,
        threads,
        routines,
        skills,
        bootLoading: false,
        unauthorized: false,
      });
    } catch (err) {
      this.setState({ bootLoading: false });
      this.handleError(err, "Failed to connect to crewbase");
    }
  }

  // ---- Debounced Refreshers ------------------------------------------------

  private scheduleRefresh(key: "bots" | "threads" | "routines"): void {
    const existing = this.refreshTimers.get(key);
    if (existing !== undefined) window.clearTimeout(existing);
    const timer = window.setTimeout(() => {
      this.refreshTimers.delete(key);
      if (key === "bots") void this.refreshBots();
      else if (key === "threads") void this.refreshThreads();
      else if (key === "routines") void this.refreshRoutines();
    }, 180);
    this.refreshTimers.set(key, timer);
  }

  async refreshProviders(): Promise<void> {
    try {
      const providers = await api.getProviders();
      this.setState({ providers });
    } catch (err) {
      this.handleError(err);
    }
  }

  async refreshBots(): Promise<void> {
    try {
      const bots = await api.listBots();
      this.setState({ bots });
    } catch (err) {
      this.handleError(err);
    }
  }

  async refreshThreads(): Promise<void> {
    try {
      const threads = await api.listThreads();
      this.setState({ threads });
    } catch (err) {
      this.handleError(err);
    }
  }

  async refreshRoutines(): Promise<void> {
    try {
      const routines = await api.listRoutines();
      this.setState({ routines });
    } catch (err) {
      this.handleError(err);
    }
  }

  async refreshSkills(): Promise<void> {
    try {
      const skills = await api.listSkills();
      this.setState({ skills });
    } catch (err) {
      this.handleError(err);
    }
  }

  // ---- SSE Event Handling --------------------------------------------------

  handleBusEvent = (event: BusEvent): void => {
    switch (event.type) {
      case "message.created":
      case "message.updated": {
        const msg = event.message;
        this.setState((prev) => {
          const list = prev.messagesByThread[msg.threadId] ?? [];
          const idx = list.findIndex((m) => m.id === msg.id);
          const nextList =
            idx >= 0
              ? list.map((m, i) => (i === idx ? msg : m))
              : [...list, msg];
          return {
            ...prev,
            messagesByThread: {
              ...prev.messagesByThread,
              [msg.threadId]: nextList,
            },
          };
        });
        break;
      }

      case "run.updated": {
        const run = event.run;
        this.setState((prev) => ({
          ...prev,
          runsById: {
            ...prev.runsById,
            [run.id]: run,
          },
        }));
        if (run.status === "succeeded" || run.status === "failed" || run.status === "cancelled") {
          void this.fetchRunDetail(run.id, true);
        }
        break;
      }

      case "run.event": {
        const { runId, event: crewEvent } = event;
        this.setState((prev) => {
          const existing = prev.eventsByRunId[runId] ?? [];
          return {
            ...prev,
            eventsByRunId: {
              ...prev.eventsByRunId,
              [runId]: [...existing, crewEvent],
            },
          };
        });
        break;
      }

      case "bot.updated": {
        const bot = event.bot;
        this.setState((prev) => {
          const idx = prev.bots.findIndex((b) => b.id === bot.id);
          const bots = idx >= 0 ? prev.bots.map((b, i) => (i === idx ? bot : b)) : [...prev.bots, bot];
          return { ...prev, bots };
        });
        this.scheduleRefresh("bots");
        break;
      }

      case "thread.updated": {
        const thread = event.thread;
        this.setState((prev) => {
          const idx = prev.threads.findIndex((t) => t.id === thread.id);
          const threads =
            idx >= 0 ? prev.threads.map((t, i) => (i === idx ? thread : t)) : [...prev.threads, thread];
          return { ...prev, threads };
        });
        this.scheduleRefresh("threads");
        break;
      }

      case "routine.updated": {
        const routine = event.routine;
        this.setState((prev) => {
          const idx = prev.routines.findIndex((r) => r.id === routine.id);
          const withNext: RoutineView = {
            ...routine,
            nextRunAt:
              "nextRunAt" in routine
                ? (routine as RoutineView).nextRunAt
                : idx >= 0
                  ? prev.routines[idx].nextRunAt
                  : null,
          };
          const routines =
            idx >= 0
              ? prev.routines.map((r, i) => (i === idx ? withNext : r))
              : [...prev.routines, withNext];
          return { ...prev, routines };
        });
        this.scheduleRefresh("routines");
        break;
      }
    }
  };

  // ---- Thread & Run Loading ------------------------------------------------

  async loadThread(threadId: string): Promise<void> {
    if (this.state.loadingThreads[threadId]) return;
    this.setState((prev) => ({
      ...prev,
      loadingThreads: { ...prev.loadingThreads, [threadId]: true },
    }));
    try {
      const [messages, runs] = await Promise.all([
        api.listThreadMessages(threadId),
        api.listThreadRuns(threadId),
      ]);
      this.setState((prev) => {
        const runsById = { ...prev.runsById };
        for (const r of runs) runsById[r.id] = r;
        // Merge in any messages that arrived via SSE while loading
        const live = prev.messagesByThread[threadId] ?? [];
        const byId = new Map<string, Message>();
        for (const m of messages) byId.set(m.id, m);
        for (const m of live) {
          if (!byId.has(m.id)) byId.set(m.id, m);
        }
        const merged = Array.from(byId.values()).sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt),
        );
        return {
          ...prev,
          messagesByThread: { ...prev.messagesByThread, [threadId]: merged },
          loadedThreads: { ...prev.loadedThreads, [threadId]: true },
          loadingThreads: { ...prev.loadingThreads, [threadId]: false },
          runsById,
        };
      });

      // Hydrate tool call counts for the most recent completed bot runs in this thread
      const recentRunIds = messages
        .filter((m) => m.role === "bot" && m.runId)
        .slice(-20)
        .map((m) => m.runId!)
        .filter((id) => !this.state.fetchedRunDetails[id]);
      for (const runId of recentRunIds) {
        void this.fetchRunDetail(runId, false);
      }
    } catch (err) {
      this.setState((prev) => ({
        ...prev,
        loadingThreads: { ...prev.loadingThreads, [threadId]: false },
      }));
      this.handleError(err, "Failed to load thread");
    }
  }

  async fetchRunDetail(runId: string, force = false): Promise<void> {
    if (!force && (this.state.fetchedRunDetails[runId] || this.state.fetchingRunDetails[runId])) {
      return;
    }
    this.setState((prev) => ({
      ...prev,
      fetchingRunDetails: { ...prev.fetchingRunDetails, [runId]: true },
    }));
    try {
      const detail = await api.getRun(runId);
      const { events, ...run } = detail;
      this.setState((prev) => ({
        ...prev,
        runsById: { ...prev.runsById, [run.id]: run },
        eventsByRunId: { ...prev.eventsByRunId, [run.id]: events },
        fetchedRunDetails: { ...prev.fetchedRunDetails, [run.id]: true },
        fetchingRunDetails: { ...prev.fetchingRunDetails, [run.id]: false },
      }));
    } catch {
      this.setState((prev) => ({
        ...prev,
        fetchingRunDetails: { ...prev.fetchingRunDetails, [runId]: false },
      }));
    }
  }

  // ---- Mutations -----------------------------------------------------------

  async createBot(payload: CreateBotPayload): Promise<{ bot: Bot; dmThread?: Thread } | null> {
    try {
      const bot = await api.createBot(payload);
      const [bots, threads] = await Promise.all([api.listBots(), api.listThreads()]);
      this.setState({ bots, threads });
      const dmThread = threads.find(
        (t) => t.kind === "dm" && t.botIds.length === 1 && t.botIds[0] === bot.id,
      );
      this.pushToast(`Created @${bot.handle}`, "success");
      return { bot, dmThread };
    } catch (err) {
      this.handleError(err, "Failed to create bot");
      return null;
    }
  }

  async updateBot(id: string, patch: UpdateBotPayload): Promise<Bot | null> {
    try {
      const bot = await api.updateBot(id, patch);
      this.setState((prev) => ({
        ...prev,
        bots: prev.bots.map((b) => (b.id === bot.id ? bot : b)),
      }));
      this.pushToast(`Updated @${bot.handle}`, "success");
      return bot;
    } catch (err) {
      this.handleError(err, "Failed to update bot");
      return null;
    }
  }

  async deleteBot(id: string): Promise<boolean> {
    try {
      await api.deleteBot(id);
      const [bots, threads, routines] = await Promise.all([
        api.listBots(),
        api.listThreads(),
        api.listRoutines(),
      ]);
      this.setState({ bots, threads, routines });
      this.pushToast("Bot deleted", "info");
      return true;
    } catch (err) {
      this.handleError(err, "Failed to delete bot");
      return false;
    }
  }

  async createChannel(name: string, botIds: string[]): Promise<Thread | null> {
    try {
      const thread = await api.createChannel(name, botIds);
      const threads = await api.listThreads();
      this.setState({ threads });
      this.pushToast(`Created #${thread.name}`, "success");
      return thread;
    } catch (err) {
      this.handleError(err, "Failed to create channel");
      return null;
    }
  }

  async updateChannel(id: string, patch: { name?: string; botIds?: string[] }): Promise<Thread | null> {
    try {
      const thread = await api.updateThread(id, patch);
      this.setState((prev) => ({
        ...prev,
        threads: prev.threads.map((t) => (t.id === thread.id ? thread : t)),
      }));
      this.pushToast(`Updated #${thread.name}`, "success");
      return thread;
    } catch (err) {
      this.handleError(err, "Failed to update channel");
      return null;
    }
  }

  async deleteChannel(id: string): Promise<boolean> {
    try {
      await api.deleteThread(id);
      const [threads, routines] = await Promise.all([api.listThreads(), api.listRoutines()]);
      this.setState({ threads, routines });
      this.pushToast("Channel deleted", "info");
      return true;
    } catch (err) {
      this.handleError(err, "Failed to delete channel");
      return false;
    }
  }

  async sendMessage(threadId: string, text: string): Promise<boolean> {
    try {
      const { message } = await api.postMessage(threadId, text);
      this.setState((prev) => {
        const list = prev.messagesByThread[threadId] ?? [];
        if (list.some((m) => m.id === message.id)) return prev;
        return {
          ...prev,
          messagesByThread: {
            ...prev.messagesByThread,
            [threadId]: [...list, message],
          },
        };
      });
      return true;
    } catch (err) {
      this.handleError(err, "Failed to send message");
      return false;
    }
  }

  async resetThread(threadId: string): Promise<void> {
    try {
      await api.resetThread(threadId);
      this.pushToast("Context reset", "info");
    } catch (err) {
      this.handleError(err, "Failed to reset context");
    }
  }

  async cancelRun(runId: string): Promise<void> {
    try {
      await api.cancelRun(runId);
    } catch (err) {
      this.handleError(err, "Failed to stop run");
    }
  }

  async createRoutine(payload: CreateRoutinePayload): Promise<RoutineView | null> {
    try {
      const routine = await api.createRoutine(payload);
      await this.refreshRoutines();
      this.pushToast(`Created routine "${routine.name}"`, "success");
      return routine;
    } catch (err) {
      this.handleError(err, "Failed to create routine");
      return null;
    }
  }

  async updateRoutine(id: string, patch: UpdateRoutinePayload): Promise<RoutineView | null> {
    try {
      const routine = await api.updateRoutine(id, patch);
      this.setState((prev) => ({
        ...prev,
        routines: prev.routines.map((r) => (r.id === routine.id ? routine : r)),
      }));
      return routine;
    } catch (err) {
      this.handleError(err, "Failed to update routine");
      return null;
    }
  }

  async deleteRoutine(id: string): Promise<boolean> {
    try {
      await api.deleteRoutine(id);
      this.setState((prev) => ({
        ...prev,
        routines: prev.routines.filter((r) => r.id !== id),
      }));
      this.pushToast("Routine deleted", "info");
      return true;
    } catch (err) {
      this.handleError(err, "Failed to delete routine");
      return false;
    }
  }

  async runRoutineNow(id: string): Promise<void> {
    try {
      await api.runRoutineNow(id);
      this.pushToast("Routine triggered", "success");
      void this.refreshRoutines();
    } catch (err) {
      this.handleError(err, "Failed to run routine");
    }
  }

  async saveSkill(name: string, description: string, body: string): Promise<Skill | null> {
    try {
      const skill = await api.saveSkill(name, { description, body });
      await this.refreshSkills();
      this.pushToast(`Saved skill /${skill.name}`, "success");
      return skill;
    } catch (err) {
      this.handleError(err, "Failed to save skill");
      return null;
    }
  }

  async deleteSkill(name: string): Promise<boolean> {
    try {
      await api.deleteSkill(name);
      await this.refreshSkills();
      this.pushToast(`Deleted skill /${name}`, "info");
      return true;
    } catch (err) {
      this.handleError(err, "Failed to delete skill");
      return false;
    }
  }
}

export const crewStore = new CrewStore();

export function useCrewStore(): AppState {
  return useSyncExternalStore(crewStore.subscribe, crewStore.getSnapshot, crewStore.getSnapshot);
}
