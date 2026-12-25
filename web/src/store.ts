import { useRef, useSyncExternalStore } from "react";
import { syncFaceRegistry } from "./faces/registry";
import { api, ApiError, getToken, setOnUnauthorized, setToken, type SseStatus } from "./api";
import {
  applyThemeToDocument,
  loadThemePreference,
  resolveTheme,
  saveThemePreference,
  subscribeSystemTheme,
  type ThemeId,
  type ThemePreference,
} from "./theme";
import type {
  ApprovalDecision,
  ApprovalRequest,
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
  UpdateInfo,
  UpdateRoutinePayload,
  WhatsNew,
} from "./types";
import { compareVersions } from "./utils";

const UPDATE_CHECKS_KEY = "crewbase.updateChecks";
const LAST_SEEN_VERSION_KEY = "crewbase.lastSeenVersion";
const UPDATE_POLL_MS = 6 * 60 * 60 * 1000;

function readLocal(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode or storage full: not worth bothering the user */
  }
}

const SIDEBAR_OPEN_KEY = "crewbase.ui.sidebarOpen";
const SIDEBAR_WIDTH_KEY = "crewbase.ui.sidebarWidth";
const INSPECTOR_OPEN_KEY = "crewbase.ui.inspectorOpen";

export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_WIDTH = 360;
export const SIDEBAR_DEFAULT_WIDTH = 260;

function readBool(key: string, fallback: boolean): boolean {
  try {
    const val = window.localStorage.getItem(key);
    if (val === "true") return true;
    if (val === "false") return false;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function writeBool(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? "true" : "false");
  } catch {
    // ignore storage errors
  }
}

function readSidebarWidth(): number {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_WIDTH_KEY);
    if (raw) {
      const parsed = Number.parseInt(raw, 10);
      if (Number.isFinite(parsed)) {
        return Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, parsed));
      }
    }
  } catch {
    // ignore
  }
  return SIDEBAR_DEFAULT_WIDTH;
}

function writeSidebarWidth(width: number): void {
  try {
    window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(Math.round(width)));
  } catch {
    // ignore
  }
}

/** Returns all DM sessions for a given bot, sorted newest first. */
export function getBotSessions(threads: Thread[], botId: string): Thread[] {
  return threads
    .filter((t) => t.kind === "dm" && t.botIds.length === 1 && t.botIds[0] === botId)
    .sort((a, b) => {
      const cmp = b.createdAt.localeCompare(a.createdAt);
      return cmp !== 0 ? cmp : b.id.localeCompare(a.id);
    });
}

/**
 * Display title for a session. The initial DM session created with a bot is named
 * after its handle; per spec, display it as "General".
 */
export function formatSessionTitle(thread: Thread, bot?: Pick<Bot, "handle"> | null): string {
  if (thread.kind === "channel") return `#${thread.name}`;
  if (bot && thread.name.trim().toLowerCase() === bot.handle.trim().toLowerCase()) {
    return "General";
  }
  return thread.name || "General";
}

export type BotSettingsTab = "general" | "memory" | "runs" | "danger";

export interface SplitPaneRequest {
  seq: number;
  direction: "horizontal" | "vertical";
  kind: "thread" | "diff" | "files" | "prs" | "terminal";
  cwd?: string;
  threadId?: string | null;
  focusPath?: string;
}

export interface AppState {
  token: string | null;
  unauthorized: boolean;
  bootLoading: boolean;
  sseStatus: SseStatus;
  version: string;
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
  approvalsById: Record<string, ApprovalRequest>;
  fetchedRunDetails: Record<string, boolean>;
  fetchingRunDetails: Record<string, boolean>;
  unreadThreadIds: Record<string, boolean>;
  toasts: Toast[];

  // Shell & UI state
  themePreference: ThemePreference;
  resolvedTheme: ThemeId;
  sidebarOpen: boolean;
  sidebarWidth: number;
  inspectorOpen: boolean;
  focusedPaneId: string;
  maximizedPaneId: string | null;
  commandPaletteOpen: boolean;

  // Additive coordination state for Chat / Inspector / Settings
  botSettingsTabRequest: { tab: BotSettingsTab; seq: number } | null;
  pendingSplitRequest: SplitPaneRequest | null;
  memoryUpdatedSeq: Record<string, number>;
  /** Scroll a thread to one message (search results). */
  messageFocus: { threadId: string; messageId: string; seq: number; at: number } | null;


  // Updates
  update: UpdateInfo | null;
  updateChecksEnabled: boolean;
  whatsNew: WhatsNew | null;
}

type Listener = () => void;

class CrewStore {
  private state: AppState;
  private listeners = new Set<Listener>();
  private toastTimers = new Map<string, number>();
  private refreshTimers = new Map<string, number>();
  private pendingBusEvents: BusEvent[] = [];
  private flushScheduled = false;
  private flushRafId: number | null = null;
  private flushTimeoutId: number | null = null;
  private requestSeq = 0;

  constructor() {
    const initialPref = loadThemePreference();
    const initialResolved = resolveTheme(initialPref);
    applyThemeToDocument(initialResolved, false);

    this.state = {
      token: getToken(),
      unauthorized: !getToken(),
      bootLoading: Boolean(getToken()),
      sseStatus: "disconnected",
      version: "0.2.0",
      update: null,
      updateChecksEnabled: readLocal(UPDATE_CHECKS_KEY) !== "off",
      whatsNew: null,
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
      approvalsById: {},
      fetchedRunDetails: {},
      fetchingRunDetails: {},
      unreadThreadIds: {},
      toasts: [],

      themePreference: initialPref,
      resolvedTheme: initialResolved,
      sidebarOpen: readBool(SIDEBAR_OPEN_KEY, true),
      sidebarWidth: readSidebarWidth(),
      inspectorOpen: readBool(INSPECTOR_OPEN_KEY, false),
      focusedPaneId: "",
      maximizedPaneId: null,
      commandPaletteOpen: false,
      botSettingsTabRequest: null,
      pendingSplitRequest: null,
      messageFocus: null,
      memoryUpdatedSeq: {},
    };

    setOnUnauthorized(() => {
      this.setState({ unauthorized: true, bootLoading: false, sseStatus: "disconnected" });
    });

    subscribeSystemTheme((nextSystem) => {
      if (this.state.themePreference === "system") {
        applyThemeToDocument(nextSystem, true);
        this.setState({ resolvedTheme: nextSystem });
      }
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
    const prevBots = this.state.bots;
    const next = typeof patch === "function" ? patch(this.state) : { ...this.state, ...patch };
    if (next === this.state) return;
    this.state = next;
    if (this.state.bots !== prevBots) {
      syncFaceRegistry(this.state.bots);
    }
    for (const listener of this.listeners) listener();
  }

  // ---- Theme & Shell UI ----------------------------------------------------

  setTheme(pref: ThemePreference): void {
    saveThemePreference(pref);
    const resolved = resolveTheme(pref);
    applyThemeToDocument(resolved, true);
    this.setState({ themePreference: pref, resolvedTheme: resolved });
  }

  setSidebarOpen(open: boolean): void {
    if (this.state.sidebarOpen === open) return;
    writeBool(SIDEBAR_OPEN_KEY, open);
    this.setState({ sidebarOpen: open });
  }

  toggleSidebar(): void {
    this.setSidebarOpen(!this.state.sidebarOpen);
  }

  setSidebarWidth(width: number): void {
    const clamped = Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, Math.round(width)));
    if (this.state.sidebarWidth === clamped) return;
    writeSidebarWidth(clamped);
    this.setState({ sidebarWidth: clamped });
  }

  setInspectorOpen(open: boolean): void {
    if (this.state.inspectorOpen === open) return;
    writeBool(INSPECTOR_OPEN_KEY, open);
    this.setState({ inspectorOpen: open });
  }

  toggleInspector(): void {
    this.setInspectorOpen(!this.state.inspectorOpen);
  }

  setFocusedPaneId(paneId: string): void {
    if (this.state.focusedPaneId === paneId) return;
    this.setState({ focusedPaneId: paneId });
  }

  setMaximizedPaneId(paneId: string | null): void {
    if (this.state.maximizedPaneId === paneId) return;
    this.setState({ maximizedPaneId: paneId });
  }

  setCommandPaletteOpen(open: boolean): void {
    if (this.state.commandPaletteOpen === open) return;
    this.setState({ commandPaletteOpen: open });
  }

  toggleCommandPalette(): void {
    this.setCommandPaletteOpen(!this.state.commandPaletteOpen);
  }

  requestBotSettingsTab(tab: BotSettingsTab): void {
    this.setState({
      botSettingsTabRequest: { tab, seq: ++this.requestSeq },
    });
  }

  clearBotSettingsTabRequest(): void {
    if (!this.state.botSettingsTabRequest) return;
    this.setState({ botSettingsTabRequest: null });
  }

  focusMessage(threadId: string, messageId: string): void {
    this.setState({ messageFocus: { threadId, messageId, seq: ++this.requestSeq, at: Date.now() } });
  }

  clearMessageFocus(seq: number): void {
    if (this.state.messageFocus?.seq === seq) this.setState({ messageFocus: null });
  }

  requestSplitPane(req: Omit<SplitPaneRequest, "seq">): void {
    this.setState({
      pendingSplitRequest: { ...req, seq: ++this.requestSeq },
    });
  }

  consumeSplitRequest(): void {
    if (!this.state.pendingSplitRequest) return;
    this.setState({ pendingSplitRequest: null });
  }

  notifyMemorySaved(botId: string): void {
    this.setState((prev) => ({
      ...prev,
      memoryUpdatedSeq: {
        ...prev.memoryUpdatedSeq,
        [botId]: (prev.memoryUpdatedSeq[botId] ?? 0) + 1,
      },
    }));
  }

  markThreadRead(threadId: string): void {
    if (!this.state.unreadThreadIds[threadId]) return;
    this.setState((prev) => {
      const next = { ...prev.unreadThreadIds };
      delete next[threadId];
      return { ...prev, unreadThreadIds: next };
    });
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
      const [providers, bots, threads, routines, skills, approvals, health] = await Promise.all([
        api.getProviders(),
        api.listBots(),
        api.listThreads(),
        api.listRoutines(),
        api.listSkills(),
        api.listApprovals().catch(() => [] as ApprovalRequest[]),
        api.getHealth().catch(() => ({ ok: false, version: this.state.version })),
      ]);
      const approvalsById: Record<string, ApprovalRequest> = {};
      for (const a of approvals) approvalsById[a.id] = a;
      this.setState({
        providers,
        bots,
        threads,
        routines,
        skills,
        approvalsById,
        version: health.version || this.state.version,
        bootLoading: false,
        unauthorized: false,
      });
      if (health.ok) void this.afterBootUpdates();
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

  private providersCheckedAt = 0;

  // ---- Updates ---------------------------------------------------------------

  private updatePollTimer: number | null = null;

  private async afterBootUpdates(): Promise<void> {
    const version = this.state.version;
    const lastSeen = readLocal(LAST_SEEN_VERSION_KEY);
    writeLocal(LAST_SEEN_VERSION_KEY, version);
    // Show what changed, once, right after moving to a new version.
    if (lastSeen && compareVersions(version, lastSeen) > 0) {
      try {
        const rel = await api.getReleaseNotes(version);
        this.setState({ whatsNew: { mode: "updated", version: rel.version, url: rel.url, notes: rel.notes } });
      } catch {
        /* no notes for this version (a dev build, or offline): skip quietly */
      }
    }
    await this.checkForUpdate();
    if (this.updatePollTimer === null) {
      this.updatePollTimer = window.setInterval(() => void this.checkForUpdate(), UPDATE_POLL_MS);
    }
  }

  async checkForUpdate(force = false): Promise<UpdateInfo | null> {
    if (!this.state.updateChecksEnabled && !force) return null;
    try {
      const update = await api.getUpdate(force);
      this.setState({ update });
      return update;
    } catch {
      return null;
    }
  }

  setUpdateChecksEnabled(enabled: boolean): void {
    writeLocal(UPDATE_CHECKS_KEY, enabled ? "on" : "off");
    this.setState({ updateChecksEnabled: enabled, update: enabled ? this.state.update : null });
    if (enabled) void this.checkForUpdate();
  }

  openUpdateNotes(): void {
    const u = this.state.update;
    if (!u?.newer || !u.latest) return;
    this.setState({ whatsNew: { mode: "update", version: u.latest, url: u.url, notes: u.notes ?? "" } });
  }

  closeWhatsNew(): void {
    this.setState({ whatsNew: null });
  }

  async refreshProviders(): Promise<void> {
    this.providersCheckedAt = Date.now();
    try {
      const providers = await api.getProviders();
      this.setState({ providers });
    } catch (err) {
      this.handleError(err);
    }
  }

  /**
   * Re-checks installed CLIs and sign-ins when the user comes back to the app, at most once a
   * minute, so signing in from a terminal shows up without pressing Re-detect.
   */
  refreshProvidersIfStale(): void {
    if (Date.now() - this.providersCheckedAt < 60_000) return;
    void this.refreshProviders();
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

  // ---- SSE Event Handling (rAF-batched to avoid per-token tree churn) -------

  handleBusEvent = (event: BusEvent): void => {
    this.pendingBusEvents.push(event);
    if (this.flushScheduled) return;
    this.flushScheduled = true;

    const runFlush = () => {
      this.flushScheduled = false;
      if (this.flushRafId !== null) {
        window.cancelAnimationFrame(this.flushRafId);
        this.flushRafId = null;
      }
      if (this.flushTimeoutId !== null) {
        window.clearTimeout(this.flushTimeoutId);
        this.flushTimeoutId = null;
      }
      this.flushBusEvents();
    };

    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      this.flushRafId = window.requestAnimationFrame(runFlush);
      // Fallback timer ensures events still flush when the window is backgrounded.
      this.flushTimeoutId = window.setTimeout(runFlush, 32);
    } else {
      runFlush();
    }
  };

  private flushBusEvents(): void {
    const batch = this.pendingBusEvents;
    if (batch.length === 0) return;
    this.pendingBusEvents = [];

    const completedRunIds: string[] = [];
    let refreshBots = false;
    let refreshThreads = false;
    let refreshRoutines = false;

    this.setState((prev) => {
      let messagesByThread = prev.messagesByThread;
      let unreadThreadIds = prev.unreadThreadIds;
      let runsById = prev.runsById;
      let eventsByRunId = prev.eventsByRunId;
      let approvalsById = prev.approvalsById;
      let bots = prev.bots;
      let threads = prev.threads;
      let routines = prev.routines;

      for (const event of batch) {
        switch (event.type) {
          case "message.created":
          case "message.updated": {
            const msg = event.message;
            const list = messagesByThread[msg.threadId] ?? [];
            const idx = list.findIndex((m) => m.id === msg.id);
            const nextList =
              idx >= 0 ? list.map((m, i) => (i === idx ? msg : m)) : [...list, msg];
            if (messagesByThread === prev.messagesByThread) {
              messagesByThread = { ...messagesByThread };
            }
            messagesByThread[msg.threadId] = nextList;
            if (event.type === "message.created" && msg.role === "bot") {
              if (unreadThreadIds === prev.unreadThreadIds) {
                unreadThreadIds = { ...unreadThreadIds };
              }
              unreadThreadIds[msg.threadId] = true;
            }
            break;
          }

          case "run.updated": {
            const run = event.run;
            if (runsById === prev.runsById) runsById = { ...runsById };
            runsById[run.id] = run;
            if (run.status === "succeeded" || run.status === "failed" || run.status === "cancelled") {
              completedRunIds.push(run.id);
            }
            break;
          }

          case "run.event": {
            const { runId, event: crewEvent } = event;
            if (eventsByRunId === prev.eventsByRunId) eventsByRunId = { ...eventsByRunId };
            const existing = eventsByRunId[runId];
            eventsByRunId[runId] = existing ? [...existing, crewEvent] : [crewEvent];
            break;
          }

          case "approval.updated": {
            const approval = event.approval;
            if (approvalsById === prev.approvalsById) approvalsById = { ...approvalsById };
            if (approval.status === "pending") {
              approvalsById[approval.id] = approval;
            } else {
              delete approvalsById[approval.id];
            }
            break;
          }

          case "bot.updated": {
            const bot = event.bot;
            const idx = bots.findIndex((b) => b.id === bot.id);
            bots = idx >= 0 ? bots.map((b, i) => (i === idx ? bot : b)) : [...bots, bot];
            refreshBots = true;
            break;
          }

          case "thread.updated": {
            const thread = event.thread;
            const idx = threads.findIndex((t) => t.id === thread.id);
            threads =
              idx >= 0 ? threads.map((t, i) => (i === idx ? thread : t)) : [...threads, thread];
            refreshThreads = true;
            break;
          }

          case "routine.updated": {
            const routine = event.routine;
            const idx = routines.findIndex((r) => r.id === routine.id);
            const withNext: RoutineView = {
              ...routine,
              nextRunAt:
                "nextRunAt" in routine
                  ? (routine as RoutineView).nextRunAt
                  : idx >= 0
                    ? routines[idx].nextRunAt
                    : null,
            };
            routines =
              idx >= 0
                ? routines.map((r, i) => (i === idx ? withNext : r))
                : [...routines, withNext];
            refreshRoutines = true;
            break;
          }
        }
      }

      return {
        ...prev,
        messagesByThread,
        unreadThreadIds,
        runsById,
        eventsByRunId,
        approvalsById,
        bots,
        threads,
        routines,
      };
    });

    for (const runId of completedRunIds) {
      void this.fetchRunDetail(runId, true);
    }
    if (refreshBots) this.scheduleRefresh("bots");
    if (refreshThreads) this.scheduleRefresh("threads");
    if (refreshRoutines) this.scheduleRefresh("routines");
  }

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

  // ---- Sessions (DM Threads per Bot) ---------------------------------------

  async createSession(
    botId: string,
    name?: string,
    opts?: { worktree?: boolean },
  ): Promise<Thread | null> {
    try {
      const thread = await api.createSession(botId, name, opts);
      this.setState((prev) => {
        const exists = prev.threads.some((t) => t.id === thread.id);
        return {
          ...prev,
          threads: exists
            ? prev.threads.map((t) => (t.id === thread.id ? thread : t))
            : [...prev.threads, thread],
        };
      });
      if (thread.worktreeBranch) {
        this.pushToast(`Isolated worktree ${thread.worktreeBranch} ready`, "success");
      }
      return thread;
    } catch (err) {
      this.handleError(err, "Failed to create session");
      return null;
    }
  }

  async renameSession(threadId: string, name: string): Promise<Thread | null> {
    const trimmed = name.trim();
    if (!trimmed) return null;
    try {
      const thread = await api.updateThread(threadId, { name: trimmed });
      this.setState((prev) => ({
        ...prev,
        threads: prev.threads.map((t) => (t.id === thread.id ? thread : t)),
      }));
      return thread;
    } catch (err) {
      this.handleError(err, "Failed to rename session");
      return null;
    }
  }

  async deleteSession(threadId: string): Promise<boolean> {
    try {
      const res = (await api.deleteThread(threadId)) as { ok: true; worktreeKept?: string };
      this.setState((prev) => {
        const nextMessages = { ...prev.messagesByThread };
        delete nextMessages[threadId];
        const nextUnread = { ...prev.unreadThreadIds };
        delete nextUnread[threadId];
        return {
          ...prev,
          threads: prev.threads.filter((t) => t.id !== threadId),
          messagesByThread: nextMessages,
          unreadThreadIds: nextUnread,
        };
      });
      this.pushToast(
        res.worktreeKept ? `Session deleted (worktree kept: ${res.worktreeKept})` : "Session deleted",
        "info",
      );
      return true;
    } catch (err) {
      this.handleError(err, "Failed to delete session");
      return false;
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

  async retryRun(runId: string): Promise<void> {
    try {
      const { run } = await api.retryRun(runId);
      this.setState((prev) => ({ ...prev, runsById: { ...prev.runsById, [run.id]: run } }));
    } catch (err) {
      this.handleError(err, "Couldn't retry that run");
    }
  }

  async cancelRun(runId: string): Promise<void> {
    try {
      await api.cancelRun(runId);
    } catch (err) {
      this.handleError(err, "Failed to stop run");
    }
  }

  async steerRun(runId: string, threadId: string, text: string): Promise<boolean> {
    try {
      const res = await api.steerRun(runId, text);
      if (res.steered && res.message) {
        const msg = res.message;
        this.setState((prev) => {
          const list = prev.messagesByThread[threadId] ?? [];
          if (list.some((m) => m.id === msg.id)) return prev;
          return {
            ...prev,
            messagesByThread: {
              ...prev.messagesByThread,
              [threadId]: [...list, msg],
            },
          };
        });
        return true;
      }
      return false;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        return false;
      }
      this.handleError(err, "Failed to steer run");
      return false;
    }
  }

  async resolveApproval(approvalId: string, decision: ApprovalDecision): Promise<boolean> {
    try {
      await api.resolveApproval(approvalId, decision);
      this.setState((prev) => {
        if (!prev.approvalsById[approvalId]) return prev;
        const next = { ...prev.approvalsById };
        delete next[approvalId];
        return { ...prev, approvalsById: next };
      });
      return true;
    } catch (err) {
      this.handleError(err, "Failed to submit approval decision");
      return false;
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

/**
 * Shallow-equality selector subscription so components only re-render when the
 * specific slice they depend on changes (avoiding whole-tree re-renders per token).
 */
export function useCrewSelector<T>(
  selector: (state: AppState) => T,
  isEqual: (a: T, b: T) => boolean = Object.is,
): T {
  const cachedRef = useRef<{ has: boolean; value: T }>({ has: false, value: undefined as T });
  const getSelection = () => {
    const next = selector(crewStore.getSnapshot());
    if (cachedRef.current.has && isEqual(cachedRef.current.value, next)) {
      return cachedRef.current.value;
    }
    cachedRef.current = { has: true, value: next };
    return next;
  };
  return useSyncExternalStore(crewStore.subscribe, getSelection, getSelection);
}

export function shallowEqualObj<T extends Record<string, unknown>>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.is(a[k], b[k])) return false;
  }
  return true;
}
