import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Check, Copy, CornerDownRight, ListPlus, Square, X } from "lucide-react";
import {
  AlertIcon,
  ArrowDownIcon,
  GearIcon,
  HashIcon,
  MenuIcon,
  ResetIcon,
  SendIcon,
  StopIcon,
} from "../components/Icons";
import { Markdown } from "../components/Markdown";
import { isMacPlatform } from "../components/ui";
import { BotAvatar, botHue, botHueStyle } from "../components/BotAvatar";
import { ProviderBadge } from "../components/ProviderBadge";
import { CollapsedToolCalls, LiveToolCalls } from "../components/ToolCalls";
import { ApprovalCard } from "../components/chat/ApprovalCard";
import { RunConsole } from "../components/chat/RunConsole";
import { Orb } from "../components/Orb";
import { BotStepLine } from "../components/BotStep";
import { crewStore, shallowEqualObj, useCrewSelector } from "../store";
import type {
  ApprovalDecision,
  ApprovalRequest,
  Bot,
  CrewEvent,
  Message,
  ProviderInfo,
  Run,
  Skill,
  Thread,
} from "../types";
import { formatClockTime, formatCost, formatTokens } from "../utils";

/** The steer shortcut as this platform writes it (⌘ on macOS, Ctrl elsewhere). */
const STEER_KEYS = isMacPlatform() ? "⌘Enter" : "Ctrl+Enter";

interface ThreadViewProps {
  thread: Thread;
  bots: Bot[];
  skills: Skill[];
  embedded?: boolean;
  onOpenMobileSidebar: () => void;
  onOpenBotSettings: (bot: Bot) => void;
  onOpenChannelSettings: (thread: Thread) => void;
}

type AutocompleteState =
  | { kind: "mention"; start: number; end: number; query: string }
  | { kind: "skill"; start: number; end: number; query: string }
  | null;

const EMPTY_MESSAGES: Message[] = [];
const WINDOW_THRESHOLD = 80;
const ESTIMATED_ROW_HEIGHT = 112;
const ROW_GAP = 16;
const OVERSCAN = 10;
const TAIL_WINDOW = 32;

/** A failed run, explained in words the user can act on, with the fix and a Retry. */
function FailedRunCallout({ run, provider, onRetry }: { run: Run; provider?: ProviderInfo; onRetry: (runId: string) => void }) {
  const [copied, setCopied] = useState(false);
  const label = provider?.label ?? "This agent CLI";
  const kind = run.errorKind ?? "other";
  const title =
    kind === "auth"
      ? `${label} needs you to sign in again`
      : kind === "limit"
        ? `${label} hit a usage or rate limit`
        : kind === "missing"
          ? `${label} isn't installed on this computer`
          : "Run failed";
  const command = kind === "auth" ? provider?.signInCommand : kind === "missing" ? provider?.installCommand : undefined;
  const steps = kind === "auth" ? provider?.signInSteps : kind === "missing" ? "Run it in a terminal, then retry." : undefined;
  const copy = () => {
    if (!command) return;
    void navigator.clipboard?.writeText(command).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div
      role="alert"
      className="mt-2 px-3 py-2.5 rounded-lg bg-danger-soft border border-danger-border text-xs text-danger-text callout-in"
    >
      <div className="flex items-start gap-2">
        <AlertIcon className="w-4 h-4 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="font-semibold">{title}</div>
          {command && (
            <div className="flex items-center gap-2">
              <code className="px-2 py-1 rounded-md bg-code-bg border border-border-subtle font-mono text-[11.5px] text-fg select-all">
                {command}
              </code>
              <button
                type="button"
                onClick={copy}
                className="px-2 py-1 rounded-md bg-elevated hover:bg-hover border border-border-default text-[11px] text-fg-secondary transition-colors"
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          )}
          {steps && <div className="text-fg-secondary">{steps}</div>}
          <details className="text-fg-muted">
            <summary className="cursor-pointer select-none hover:text-fg-secondary">What the CLI said</summary>
            <div className="mt-1 font-mono text-[11px] whitespace-pre-wrap break-words">{run.error || "Unknown error"}</div>
          </details>
        </div>
        <button
          type="button"
          onClick={() => onRetry(run.id)}
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-elevated hover:bg-hover text-fg border border-border-default text-[11px] font-medium transition-colors"
        >
          <ResetIcon className="w-3 h-3" />
          <span>Retry</span>
        </button>
      </div>
    </div>
  );
}

interface MessageRowProps {
  msg: Message;
  bot?: Bot;
  provider?: ProviderInfo;
  onRetryRun: (runId: string) => void;
  run?: Run;
  events?: CrewEvent[];
  fetchedRunDetail: boolean;
  onOpenBotSettings: (bot: Bot) => void;
  onCancelRun: (runId: string) => void;
  onEnsureRunLoaded: (runId: string) => void;
  onMeasure?: (id: string, height: number) => void;
  /** Channel members, to show a hand-off line when this message mentions another bot. */
  members?: Bot[];
}

const MessageRow = memo(function MessageRow({
  msg,
  bot,
  provider,
  onRetryRun,
  run,
  events,
  fetchedRunDetail,
  onOpenBotSettings,
  onCancelRun,
  onEnsureRunLoaded,
  onMeasure,
  members,
}: MessageRowProps) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  // Only messages that just arrived animate in; history appears at once.
  const [fresh] = useState(() => isFreshMessage(msg.createdAt));
  const enterClass = fresh ? " message-in" : "";
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(t);
  }, [copied]);
  const copyText = () => {
    void navigator.clipboard?.writeText(msg.text).then(
      () => setCopied(true),
      () => undefined,
    );
  };

  useLayoutEffect(() => {
    if (!onMeasure || !rowRef.current) return;
    const h = rowRef.current.offsetHeight;
    if (h > 0) onMeasure(msg.id, h + ROW_GAP);
  }, [onMeasure, msg.id, msg.text, run?.status, events?.length]);

  if (msg.role === "system") {
    return (
      <div ref={rowRef} data-message-id={msg.id} data-message-role="system" className={`flex justify-center py-1${enterClass}`}>
        <span className="px-3 py-1 rounded-full bg-elevated/80 border border-border-subtle text-[11.5px] text-fg-muted text-center">
          {msg.text}
        </span>
      </div>
    );
  }

  if (msg.role === "user") {
    return (
      <div ref={rowRef} data-message-id={msg.id} data-message-role="user" className={`flex justify-end${enterClass}`}>
        <div className="max-w-[82%] space-y-1">
          <div className="px-3.5 py-2.5 rounded-2xl rounded-br-sm bg-bubble-user border border-border-subtle text-fg">
            <Markdown text={msg.text} />
          </div>
          <div className="text-[10.5px] text-fg-muted text-right pr-1">
            {formatClockTime(msg.createdAt)}
          </div>
        </div>
      </div>
    );
  }

  const isActive = run?.status === "running" || run?.status === "queued";
  const isFailed = run?.status === "failed";
  const isCancelled = run?.status === "cancelled";
  const hue = botHue({ handle: bot?.handle || bot?.name, emoji: bot?.emoji });

  return (
    <div
      ref={rowRef}
      data-message-id={msg.id}
      data-message-role="bot"
      className={`flex items-start gap-3 group${enterClass}`}
      style={botHueStyle(hue)}
    >
      <button
        type="button"
        onClick={() => bot && onOpenBotSettings(bot)}
        disabled={!bot}
        title={bot ? `${bot.name} settings` : undefined}
        className="shrink-0 mt-0.5 rounded-lg hover:brightness-110 transition-all"
      >
        <BotAvatar
          icon={bot?.emoji}
          name={bot?.name}
          provider={bot?.provider}
          size="md"
          state={isActive ? "running" : isFailed ? "failed" : "idle"}
        />
      </button>

      <div className="flex-1 min-w-0">
        <div className="flex items-center flex-wrap gap-2 mb-1">
          <span className="text-[13.5px] font-semibold text-fg">
            {bot?.name ?? "Bot"}
          </span>
          {bot?.job && <span className="text-[11.5px] text-fg-muted truncate max-w-[16rem]">{bot.job.split(/[.\n]/)[0]}</span>}
          <span className="text-[11px] text-fg-muted">{formatClockTime(msg.createdAt)}</span>
          {isCancelled && (
            <span className="px-1.5 py-0.5 rounded text-[10px] bg-elevated text-fg-muted">
              Cancelled
            </span>
          )}
          {!isActive && run && (run.inputTokens != null || run.costUsd != null) && (
            <span className="text-[10.5px] font-mono text-fg-muted opacity-0 group-hover:opacity-100 transition-opacity ml-auto">
              {formatTokens(run.inputTokens)} in · {formatTokens(run.outputTokens)} out
              {run.costUsd != null && run.costUsd > 0 ? ` · ${formatCost(run.costUsd)}` : ""}
            </span>
          )}
          {!isActive && msg.text && (
            <button
              type="button"
              onClick={copyText}
              title={copied ? "Copied" : "Copy message"}
              aria-label={copied ? "Copied" : "Copy message"}
              className={`${
                run && (run.inputTokens != null || run.costUsd != null) ? "" : "ml-auto "
              }inline-flex items-center justify-center w-6 h-6 rounded-md text-fg-muted hover:text-fg hover:bg-hover opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity`}
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>

        {/* Message body */}
        {msg.text ? <Markdown text={msg.text} streaming={isActive} /> : null}

        {/* Hand-off: this message passes work to other bots in the channel */}
        {!isActive && members && bot && (() => {
          const to = members.filter((m) => m.id !== bot.id && new RegExp(`@${m.handle}\\b`, "i").test(msg.text));
          if (to.length === 0) return null;
          return (
            <div className="handoff">
              <CornerDownRight size={13} strokeWidth={1.75} className="shrink-0 text-muted" aria-hidden="true" />
              <span>
                {bot.name} handed this to {to.map((m) => m.name).join(" and ")}
              </span>
              <span className="handoff-marks" aria-hidden="true">
                {to.map((m) => (
                  <BotAvatar key={m.id} icon={m.emoji} name={m.name} provider={m.provider} size="xs" />
                ))}
              </span>
            </div>
          );
        })()}

        {/* Active run state */}
        {isActive && run && (
          <div className="mt-2 space-y-1.5">
            <div className="flex items-center gap-2.5">
              {bot ? <BotStepLine botId={bot.id} className="text-[12px]" /> : <span className="text-xs text-fg-muted">Working</span>}
              <button
                type="button"
                onClick={() => onCancelRun(run.id)}
                aria-label={`Stop ${bot?.name ?? "this run"}`}
                title="Stop"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-fg-muted hover:bg-danger-soft hover:text-danger-text text-[11px] font-medium opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
              >
                <StopIcon className="w-3 h-3" />
                <span>Stop</span>
              </button>
            </div>
            <LiveToolCalls events={events} />
          </div>
        )}

        {/* Failed run callout */}
        {isFailed && run && <FailedRunCallout run={run} provider={provider} onRetry={onRetryRun} />}

        {/* Completed tool calls collapsed */}
        {!isActive && msg.runId && (
          <CollapsedToolCalls
            events={events}
            fetched={fetchedRunDetail}
            onEnsureLoaded={() => onEnsureRunLoaded(msg.runId!)}
          />
        )}
      </div>
    </div>
  );
});

const FRESH_MESSAGE_MS = 4000;
function isFreshMessage(createdAt: string): boolean {
  const t = Date.parse(createdAt);
  return Number.isFinite(t) && Date.now() - t < FRESH_MESSAGE_MS;
}

function formatElapsed(startedAt: string, nowMs: number): string {
  const start = Date.parse(startedAt);
  if (!Number.isFinite(start)) return "0:00";
  const secs = Math.max(0, Math.floor((nowMs - start) / 1000));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

export const ThreadView = memo(function ThreadView({
  thread,
  bots,
  skills,
  embedded = false,
  onOpenMobileSidebar,
  onOpenBotSettings,
  onOpenChannelSettings,
}: ThreadViewProps) {
  const threadId = thread.id;

  // Fine-grained store subscription: only updates when THIS thread's data changes.
  const messages = useCrewSelector((s) => s.messagesByThread[threadId] ?? EMPTY_MESSAGES);
  const loading = useCrewSelector((s) => Boolean(s.loadingThreads[threadId]));
  const providers = useCrewSelector((s) => s.providers);
  const messageFocus = useCrewSelector((s) =>
    s.messageFocus && s.messageFocus.threadId === threadId ? s.messageFocus : null,
  );
  const threadLoaded = useCrewSelector((s) => Boolean(s.loadedThreads[threadId]));
  const threadRuns = useCrewSelector((s) => {
    const out: Record<string, Run> = {};
    for (const r of Object.values(s.runsById)) {
      if (r.threadId === threadId) out[r.id] = r;
    }
    return out;
  }, shallowEqualObj);
  const threadEvents = useCrewSelector((s) => {
    const out: Record<string, CrewEvent[]> = {};
    for (const r of Object.values(s.runsById)) {
      if (r.threadId === threadId && s.eventsByRunId[r.id]) {
        out[r.id] = s.eventsByRunId[r.id];
      }
    }
    return out;
  }, shallowEqualObj);
  const threadFetched = useCrewSelector((s) => {
    const out: Record<string, boolean> = {};
    for (const r of Object.values(s.runsById)) {
      if (r.threadId === threadId && s.fetchedRunDetails[r.id]) {
        out[r.id] = true;
      }
    }
    return out;
  }, shallowEqualObj);
  const threadApprovals = useCrewSelector(
    (s) => {
      const out: Record<string, ApprovalRequest> = {};
      for (const a of Object.values(s.approvalsById)) {
        if (a.threadId === threadId && a.status === "pending") out[a.id] = a;
      }
      return out;
    },
    shallowEqualObj,
  );

  const pendingApprovals = useMemo(
    () => Object.values(threadApprovals).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [threadApprovals],
  );

  const botsById = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots]);
  const [consoleOpen, setConsoleOpenState] = useState(() => {
    try {
      return window.localStorage.getItem("crewbase.ui.console") !== "0";
    } catch {
      return true;
    }
  });
  const setConsoleOpen = (open: boolean) => {
    setConsoleOpenState(open);
    try {
      window.localStorage.setItem("crewbase.ui.console", open ? "1" : "0");
    } catch {
      // ignore
    }
  };

  const members = useMemo(
    () => thread.botIds.map((id) => botsById.get(id)).filter((b): b is Bot => Boolean(b)),
    [thread.botIds, botsById],
  );
  const dmBot = thread.kind === "dm" ? members[0] ?? null : null;

  // Load thread messages & runs when switching threads
  useEffect(() => {
    void crewStore.loadThread(threadId);
  }, [threadId]);

  const activeRunsList = useMemo(
    () =>
      Object.values(threadRuns)
        .filter((r) => r.status === "running" || r.status === "queued")
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt)),
    [threadRuns],
  );

  const runningRuns = useMemo(
    () => activeRunsList.filter((r) => r.status === "running"),
    [activeRunsList],
  );
  const queuedRuns = useMemo(
    () => activeRunsList.filter((r) => r.status === "queued"),
    [activeRunsList],
  );
  const steerableRun = useMemo(
    () => runningRuns.find((r) => r.canSteer) ?? null,
    [runningRuns],
  );

  // Elapsed timer while a run is active
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (runningRuns.length === 0) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [runningRuns.length]);

  // Queued / running runs in this thread that don't yet have a message row
  const orphanActiveRuns = useMemo(() => {
    const messageRunIds = new Set(messages.map((m) => m.runId).filter(Boolean));
    return activeRunsList.filter((r) => !messageRunIds.has(r.id));
  }, [activeRunsList, messages]);

  // Windowing + Autoscroll state
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const heightsRef = useRef<Map<string, number>>(new Map());
  const scrollRafRef = useRef<number | null>(null);
  const [showJumpButton, setShowJumpButton] = useState(false);
  const [viewport, setViewport] = useState({ scrollTop: 0, clientHeight: 720, pinned: true });
  const [, setHeightTick] = useState(0);

  const useWindowing = messages.length > WINDOW_THRESHOLD;

  const handleMeasure = useCallback((id: string, height: number) => {
    const prev = heightsRef.current.get(id);
    if (prev !== undefined && Math.abs(prev - height) < 4) return;
    heightsRef.current.set(id, height);
    // Only trigger re-calculation when scrolled away from bottom so live streaming stays steady.
    if (!isNearBottomRef.current) {
      setHeightTick((t) => (t + 1) % 10000);
    }
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    isNearBottomRef.current = true;
    setShowJumpButton(false);
    setViewport((v) => (v.pinned ? v : { ...v, pinned: true }));
  }, []);

  // Reset scroll & height cache when changing thread
  useEffect(() => {
    isNearBottomRef.current = true;
    heightsRef.current.clear();
    setShowJumpButton(false);
    setViewport({ scrollTop: 0, clientHeight: scrollRef.current?.clientHeight || 720, pinned: true });
    requestAnimationFrame(() => scrollToBottom("auto"));
  }, [threadId, scrollToBottom]);

  // Observe scroll container resize for accurate windowing
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      setViewport((v) =>
        Math.abs(v.clientHeight - el.clientHeight) < 8 ? v : { ...v, clientHeight: el.clientHeight },
      );
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Track streaming updates to autoscroll if user hasn't scrolled up
  const lastMsg = messages[messages.length - 1];
  const lastRunEventsLen = lastMsg?.runId ? (threadEvents[lastMsg.runId]?.length ?? 0) : 0;

  useEffect(() => {
    if (isNearBottomRef.current) {
      requestAnimationFrame(() => scrollToBottom("auto"));
    } else if (messages.length > 0) {
      setShowJumpButton(true);
    }
  }, [
    messages.length,
    lastMsg?.text,
    lastRunEventsLen,
    orphanActiveRuns.length,
    pendingApprovals.length,
    scrollToBottom,
  ]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distance < 80;
    isNearBottomRef.current = near;
    if (near) setShowJumpButton(false);

    if (!useWindowing) return;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const cur = scrollRef.current;
      if (!cur) return;
      const dist = cur.scrollHeight - cur.scrollTop - cur.clientHeight;
      setViewport({
        scrollTop: cur.scrollTop,
        clientHeight: cur.clientHeight || 720,
        pinned: dist < 80,
      });
    });
  }, [useWindowing]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  // Jump to a message picked in search: scroll the list near it (so the window
  // renders it), then center it and flash it briefly.
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const focusIdx = messageFocus ? messages.findIndex((m) => m.id === messageFocus.messageId) : -1;
  const focusFound = focusIdx >= 0;
  useEffect(() => {
    if (!messageFocus) return;
    const seq = messageFocus.seq;
    // A pick that never reached an open chat shouldn't fire much later.
    if (Date.now() - messageFocus.at > 8000) {
      crewStore.clearMessageFocus(seq);
      return;
    }
    if (!focusFound) {
      // Only give up once this thread has finished loading from the server.
      if (threadLoaded && !loading) {
        crewStore.clearMessageFocus(seq);
        crewStore.pushToast("That message is older than this chat has loaded.", "info");
      }
      return;
    }
    let raf1 = 0;
    let raf2 = 0;
    let timer = 0;
    // Wait two frames so the "scroll to bottom" on opening a thread runs first.
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        const el = scrollRef.current;
        const list = messagesRef.current;
        const idx = list.findIndex((m) => m.id === messageFocus.messageId);
        if (!el || idx < 0) return;
        isNearBottomRef.current = false;
        if (useWindowing) {
          let y = 0;
          for (let i = 0; i < idx; i++) y += heightsRef.current.get(list[i].id) ?? ESTIMATED_ROW_HEIGHT;
          const top = Math.max(0, y - el.clientHeight / 3);
          el.scrollTop = top;
          setViewport({ scrollTop: top, clientHeight: el.clientHeight || 720, pinned: false });
        }
        timer = window.setTimeout(() => {
          const row = el.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(messageFocus.messageId)}"]`);
          if (row) {
            row.scrollIntoView({ block: "center", behavior: "smooth" });
            row.classList.remove("message-flash");
            void row.offsetWidth;
            row.classList.add("message-flash");
            window.setTimeout(() => row.classList.remove("message-flash"), 2000);
          }
          crewStore.clearMessageFocus(seq);
        }, useWindowing ? 60 : 0);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.clearTimeout(timer);
    };
    // Keyed on the pick, not on every streamed message, so live output can't restart the jump.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageFocus?.seq, focusFound, threadLoaded, loading, useWindowing]);

  // Compute windowed slice for long threads
  const windowSlice = useMemo(() => {
    const total = messages.length;
    if (total <= WINDOW_THRESHOLD) {
      return { start: 0, end: total, topSpacer: 0, bottomSpacer: 0 };
    }
    const cache = heightsRef.current;
    if (viewport.pinned) {
      const start = Math.max(0, total - TAIL_WINDOW);
      let topSpacer = 0;
      for (let i = 0; i < start; i++) {
        topSpacer += cache.get(messages[i].id) ?? ESTIMATED_ROW_HEIGHT;
      }
      return { start, end: total, topSpacer, bottomSpacer: 0 };
    }

    const viewTop = viewport.scrollTop;
    const viewBottom = viewTop + viewport.clientHeight;
    let y = 0;
    let firstVisible = 0;
    let foundFirst = false;
    let lastVisible = total - 1;

    for (let i = 0; i < total; i++) {
      const h = cache.get(messages[i].id) ?? ESTIMATED_ROW_HEIGHT;
      if (!foundFirst && y + h >= viewTop) {
        firstVisible = i;
        foundFirst = true;
      }
      if (foundFirst && y > viewBottom) {
        lastVisible = i;
        break;
      }
      y += h;
    }

    const start = Math.max(0, firstVisible - OVERSCAN);
    const end = Math.min(total, lastVisible + OVERSCAN + 1);
    let topSpacer = 0;
    for (let i = 0; i < start; i++) {
      topSpacer += cache.get(messages[i].id) ?? ESTIMATED_ROW_HEIGHT;
    }
    let bottomSpacer = 0;
    for (let i = end; i < total; i++) {
      bottomSpacer += cache.get(messages[i].id) ?? ESTIMATED_ROW_HEIGHT;
    }
    return { start, end, topSpacer, bottomSpacer };
  }, [messages, viewport]);

  const visibleMessages = useMemo(
    () => messages.slice(windowSlice.start, windowSlice.end),
    [messages, windowSlice.start, windowSlice.end],
  );

  // Stable callbacks for MessageRow memoization
  const handleCancelRun = useCallback((runId: string) => {
    void crewStore.cancelRun(runId);
  }, []);
  const handleRetryRun = useCallback((runId: string) => {
    void crewStore.retryRun(runId);
  }, []);
  const handleEnsureRunLoaded = useCallback((runId: string) => {
    void crewStore.fetchRunDetail(runId);
  }, []);
  const handleDecideApproval = useCallback(async (approvalId: string, decision: ApprovalDecision) => {
    await crewStore.resolveApproval(approvalId, decision);
  }, []);

  // Composer state
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [autocomplete, setAutocomplete] = useState<AutocompleteState>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Auto-grow textarea
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 180)}px`;
  }, [draft]);

  // Focus composer on thread switch
  useEffect(() => {
    setAutocomplete(null);
    textareaRef.current?.focus();
  }, [threadId]);

  const updateAutocomplete = (value: string, caret: number) => {
    const before = value.slice(0, caret);

    if (before.startsWith("/") && !/\s/.test(before)) {
      setAutocomplete({ kind: "skill", start: 0, end: caret, query: before.slice(1).toLowerCase() });
      setActiveIndex(0);
      return;
    }

    const mentionMatch = before.match(/(^|\s)@([a-z0-9-]*)$/i);
    if (mentionMatch) {
      const query = (mentionMatch[2] ?? "").toLowerCase();
      const start = caret - query.length - 1;
      setAutocomplete({ kind: "mention", start, end: caret, query });
      setActiveIndex(0);
      return;
    }

    setAutocomplete(null);
  };

  const autocompleteItems = useMemo(() => {
    if (!autocomplete) return [];
    if (autocomplete.kind === "mention") {
      const pool = members.length > 0 ? members : bots;
      return pool
        .filter(
          (b) =>
            b.handle.toLowerCase().includes(autocomplete.query) ||
            b.name.toLowerCase().includes(autocomplete.query),
        )
        .map((b) => ({
          id: b.id,
          insert: `@${b.handle} `,
          primary: `@${b.handle}`,
          secondary: b.name,
          prefix: "@",
        }));
    }
    return skills
      .filter(
        (s) =>
          s.name.toLowerCase().includes(autocomplete.query) ||
          s.description.toLowerCase().includes(autocomplete.query),
      )
      .map((s) => ({
        id: s.name,
        insert: `/${s.name} `,
        primary: `/${s.name}`,
        secondary: s.description || "Skill",
        prefix: "/",
      }));
  }, [autocomplete, members, bots, skills]);

  const applyAutocomplete = (insertText: string) => {
    if (!autocomplete) return;
    const next = draft.slice(0, autocomplete.start) + insertText + draft.slice(autocomplete.end);
    const nextCaret = autocomplete.start + insertText.length;
    setDraft(next);
    setAutocomplete(null);
    requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus();
        ta.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setAutocomplete(null);
    const prev = draft;
    setDraft("");
    isNearBottomRef.current = true;
    const ok = await crewStore.sendMessage(threadId, trimmed);
    setSending(false);
    if (!ok) {
      setDraft(prev);
    }
    textareaRef.current?.focus();
  };

  const handleSteer = async () => {
    const trimmed = draft.trim();
    if (!trimmed || sending || !steerableRun) return;
    setSending(true);
    setAutocomplete(null);
    const prev = draft;
    setDraft("");
    isNearBottomRef.current = true;
    const steered = await crewStore.steerRun(steerableRun.id, threadId, trimmed);
    if (!steered) {
      // Turn may have just finished — fall back cleanly to queueing the message instead of dropping it.
      const queued = await crewStore.sendMessage(threadId, trimmed);
      if (!queued) setDraft(prev);
    }
    setSending(false);
    textareaRef.current?.focus();
  };

  const handleStopActive = () => {
    for (const r of runningRuns) void crewStore.cancelRun(r.id);
    if (runningRuns.length === 0 && queuedRuns.length > 0) {
      void crewStore.cancelRun(queuedRuns[0].id);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (autocomplete && autocompleteItems.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % autocompleteItems.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) => (i - 1 + autocompleteItems.length) % autocompleteItems.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const choice = autocompleteItems[Math.min(activeIndex, autocompleteItems.length - 1)];
        if (choice) applyAutocomplete(choice.insert);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setAutocomplete(null);
        return;
      }
    }

    // Cmd/Ctrl+Enter steers immediately when the running CLI supports mid-turn steering
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && steerableRun && draft.trim() && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSteer();
      return;
    }

    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleReset = async () => {
    if (resetting) return;
    setResetting(true);
    try {
      await crewStore.resetThread(threadId);
    } finally {
      setResetting(false);
    }
  };

  const isWorking = activeRunsList.length > 0;
  const placeholder = isWorking
    ? steerableRun
      ? `Type to queue a follow-up, or ${STEER_KEYS} to steer this turn…`
      : "Type to queue a follow-up message…"
    : thread.kind === "dm" && dmBot
      ? `Message ${dmBot.name}…`
      : `Message #${thread.name} (use @handle to direct a bot)…`;

  const primaryRunning = runningRuns[0] ?? null;
  const primaryRunningBot = primaryRunning ? botsById.get(primaryRunning.botId) : undefined;

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full bg-app">
      {/* Thread Header (hidden when embedded in WorkspaceGrid pane chrome) */}
      {!embedded && (
        <header className="h-12 px-4 flex items-center justify-between gap-3 border-b border-border-subtle bg-app shrink-0 app-drag">
          <div className="flex items-center gap-2.5 min-w-0 app-no-drag">
            <button
              type="button"
              onClick={onOpenMobileSidebar}
              className="md:hidden p-1.5 -ml-1.5 rounded-md text-fg-muted hover:text-fg hover:bg-hover"
              aria-label="Open sidebar"
            >
              <MenuIcon className="w-4 h-4" />
            </button>

            {thread.kind === "dm" && dmBot ? (
              <div className="flex items-center gap-2 min-w-0">
                <BotAvatar icon={dmBot.emoji} name={dmBot.name} provider={dmBot.provider} size="sm" />
                <h1 className="text-[14px] font-semibold text-fg m-0 truncate">{dmBot.name}</h1>
                <span className="text-xs font-mono text-fg-muted hidden sm:inline">
                  @{dmBot.handle}
                </span>
                <ProviderBadge provider={dmBot.provider} compact />
                {dmBot.job && (
                  <span
                    className="text-xs text-fg-muted truncate hidden lg:inline border-l border-border-subtle pl-2.5 max-w-md"
                    title={dmBot.job}
                  >
                    {dmBot.job}
                  </span>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <HashIcon className="w-4 h-4 text-fg-muted shrink-0" />
                <h1 className="text-[14px] font-semibold text-fg m-0 truncate">{thread.name}</h1>
                <div className="hidden sm:flex items-center gap-2 pl-2.5 ml-0.5 border-l border-border-subtle">
                  <div className="flex items-center -space-x-1">
                    {members.map((m) => {
                      const busy = activeRunsList.some((r) => r.botId === m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onOpenBotSettings(m)}
                          title={`${m.name} (@${m.handle}) · settings`}
                          aria-label={`${m.name} settings`}
                          className="rounded-[7px] ring-2 ring-[var(--bg-app)] hover:z-10 hover:-translate-y-px transition-transform"
                        >
                          <Orb seed={m.handle} hue={botHue(m)} size={22} state={busy ? "running" : "idle"} />
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-[12px] text-fg-muted whitespace-nowrap">
                    {(() => {
                      const busy = new Set(activeRunsList.map((r) => r.botId)).size;
                      return busy > 0 ? (
                        <><span className="text-fg-secondary">{busy} of {members.length}</span> working</>
                      ) : (
                        `${members.length} bots`
                      );
                    })()}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 app-no-drag">
            <button
              type="button"
              onClick={handleReset}
              disabled={resetting}
              title="Start a fresh CLI session in this thread (memory is preserved)"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-fg-secondary hover:text-fg hover:bg-hover border border-border-subtle transition-colors disabled:opacity-40"
            >
              <ResetIcon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{resetting ? "Resetting…" : "Reset context"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (thread.kind === "dm" && dmBot) onOpenBotSettings(dmBot);
                else onOpenChannelSettings(thread);
              }}
              title={thread.kind === "dm" ? "Bot settings" : "Channel settings"}
              aria-label={thread.kind === "dm" ? "Bot settings" : "Channel settings"}
              className="p-1.5 rounded-md text-fg-secondary hover:text-fg hover:bg-hover border border-border-subtle transition-colors"
            >
              <GearIcon className="w-4 h-4" />
            </button>
          </div>
        </header>
      )}

      <div className="flex-1 flex min-h-0">
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
      {/* Message List (windowed for long threads) */}
      <div className="relative flex-1 min-h-0">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="fade-top h-full overflow-y-auto px-4 sm:px-6 py-5"
        >
          <div className="max-w-3xl mx-auto">
            {loading && messages.length === 0 ? (
              <div className="py-6 space-y-6" aria-busy="true" aria-label="Loading messages">
                {[0.72, 0.5, 0.64].map((w, i) => (
                  <div key={i} className="flex items-start gap-3">
                    <div className="skeleton w-8 h-8 shrink-0 rounded-lg" />
                    <div className="flex-1 space-y-2 pt-1">
                      <div className="skeleton h-3 w-28" />
                      <div className="skeleton h-3" style={{ width: `${w * 100}%` }} />
                      <div className="skeleton h-3" style={{ width: `${w * 70}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : messages.length === 0 && orphanActiveRuns.length === 0 && pendingApprovals.length === 0 ? (
              <div className="py-14 text-center space-y-2">
                {dmBot ? (
                  <>
                    <div className="flex justify-center">
                      <BotAvatar icon={dmBot.emoji} name={dmBot.name} provider={dmBot.provider} size="lg" />
                    </div>
                    <div className="text-sm font-medium text-fg">
                      Start a conversation with {dmBot.name}
                    </div>
                    <p className="text-xs text-fg-muted max-w-md mx-auto m-0">{dmBot.job}</p>
                  </>
                ) : (
                  <>
                    {members.length > 0 && (
                      <div className="flex items-end justify-center gap-6 pb-2">
                        {members.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => onOpenBotSettings(m)}
                            className="flex flex-col items-center gap-2 rounded-lg hover:bg-hover px-2 py-2 transition-colors"
                            title={`${m.name} settings`}
                          >
                            <BotAvatar icon={m.emoji} name={m.name} provider={m.provider} size="lg" />
                            <span className="text-[11px] font-mono text-fg-muted">@{m.handle}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="text-sm font-medium text-fg">#{thread.name}</div>
                    <p className="text-xs text-fg-muted max-w-md mx-auto m-0">
                      Mention a teammate with{" "}
                      <code className="px-1 py-0.5 rounded bg-code-bg font-mono">@handle</code> to
                      hand them work. They can mention each other to pass it on.
                    </p>
                  </>
                )}
              </div>
            ) : (
              <>
                {windowSlice.topSpacer > 0 && (
                  <div aria-hidden="true" style={{ height: `${windowSlice.topSpacer}px` }} />
                )}

                <div className="space-y-4">
                  {visibleMessages.map((msg) => (
                    <MessageRow
                      key={msg.id}
                      msg={msg}
                      bot={msg.botId ? botsById.get(msg.botId) : undefined}
                      provider={providers.find((p) => p.id === (msg.botId ? botsById.get(msg.botId)?.provider : undefined))}
                      onRetryRun={handleRetryRun}
                      run={msg.runId ? threadRuns[msg.runId] : undefined}
                      events={msg.runId ? threadEvents[msg.runId] : undefined}
                      fetchedRunDetail={Boolean(msg.runId && threadFetched[msg.runId])}
                      onOpenBotSettings={onOpenBotSettings}
                      onCancelRun={handleCancelRun}
                      onEnsureRunLoaded={handleEnsureRunLoaded}
                      onMeasure={useWindowing ? handleMeasure : undefined}
                      members={thread.kind === "channel" ? members : undefined}
                    />
                  ))}
                </div>

                {windowSlice.bottomSpacer > 0 && (
                  <div aria-hidden="true" style={{ height: `${windowSlice.bottomSpacer}px` }} />
                )}

                {/* Queued runs not yet attached to a message */}
                {orphanActiveRuns.length > 0 && (
                  <div className="space-y-4 mt-4">
                    {orphanActiveRuns.map((run) => {
                      const bot = botsById.get(run.botId);
                      const hue = botHue({ handle: bot?.handle || bot?.name, emoji: bot?.emoji });
                      return (
                        <div key={run.id} className="flex items-start gap-3" style={botHueStyle(hue)}>
                          <div className="shrink-0 mt-0.5">
                            <BotAvatar
                              icon={bot?.emoji}
                              name={bot?.name}
                              provider={bot?.provider}
                              size="md"
                              state={run.status === "running" || run.status === "queued" ? "running" : "idle"}
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-[13.5px] font-semibold bot-name-tint">
                                {bot?.name ?? "Bot"}
                              </span>
                              {bot && (
                                <span className="text-xs font-mono text-fg-muted">@{bot.handle}</span>
                              )}
                            </div>
                            <div className="flex items-center gap-2.5">
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                                <span className="w-1.5 h-1.5 rounded-full bot-accent-line animate-pulse" />
                                <span className="working-shimmer">
                                  {run.status === "queued" ? "queued…" : "working…"}
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCancelRun(run.id)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-elevated hover:bg-danger-soft text-fg-secondary hover:text-danger-text border border-border-default hover:border-danger-border text-[11px] font-medium transition-colors"
                              >
                                <StopIcon className="w-3 h-3" />
                                <span>{run.status === "queued" ? "Cancel" : "Stop"}</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Pending inline approval prompts */}
                {pendingApprovals.length > 0 && (
                  <div className="space-y-3 mt-4">
                    {pendingApprovals.map((approval) => (
                      <ApprovalCard
                        key={approval.id}
                        approval={approval}
                        bot={botsById.get(approval.botId)}
                        onDecide={handleDecideApproval}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Jump to bottom pill */}
        {showJumpButton && (
          <button
            type="button"
            onClick={() => scrollToBottom("smooth")}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-elevated border border-border-default text-xs text-fg shadow-lg hover:bg-hover transition-colors"
          >
            <ArrowDownIcon className="w-3.5 h-3.5" />
            <span>Jump to latest</span>
          </button>
        )}
      </div>

      {/* Composer + Live Run Control Bar */}
      <div className="px-4 sm:px-6 pb-4 pt-2 border-t border-border-subtle bg-app shrink-0">
        <div className="max-w-3xl mx-auto relative">
          {/* Active run bar (Stop + queued count). With Activity open it only shows for a queue. */}
          {isWorking && (!consoleOpen || queuedRuns.length > 0 || Object.keys(threadRuns).length === 0) && (
            <div
              className="mb-2 flex items-center justify-between gap-2 px-3 py-1.5 rounded-[8px] bg-surface border border-border-subtle text-[12px]"
              style={
                primaryRunningBot
                  ? botHueStyle(botHue({ handle: primaryRunningBot.handle, emoji: primaryRunningBot.emoji }))
                  : undefined
              }
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-1.5 h-1.5 rounded-full bot-accent-line animate-pulse shrink-0" />
                <span className="text-secondary truncate">
                  {primaryRunning
                    ? runningRuns.length > 1
                      ? `${new Set(runningRuns.map((r) => r.botId)).size} bots working · ${formatElapsed(primaryRunning.startedAt, nowMs)}`
                      : `${primaryRunningBot?.name ?? "Bot"} is working · ${formatElapsed(primaryRunning.startedAt, nowMs)}`
                    : `${queuedRuns.length} queued`}
                </span>
                {queuedRuns.length > 0 && primaryRunning && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-elevated border border-border-subtle text-[11px] text-secondary tabular-nums">
                    <span>{queuedRuns.length} queued</span>
                    <button
                      type="button"
                      onClick={() => handleCancelRun(queuedRuns[queuedRuns.length - 1].id)}
                      title="Cancel latest queued follow-up"
                      aria-label="Cancel latest queued follow-up"
                      className="text-fg-muted hover:text-danger-text transition-colors cursor-pointer"
                    >
                      <X size={11} strokeWidth={2} />
                    </button>
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={handleStopActive}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-elevated hover:bg-danger-soft text-fg-secondary hover:text-danger-text border border-border-default hover:border-danger-border text-[11px] font-medium transition-colors shrink-0 cursor-pointer"
              >
                <Square size={10} strokeWidth={2} className="fill-current" />
                <span>Stop</span>
                <span className="text-[10px] text-fg-muted ml-0.5">Esc</span>
              </button>
            </div>
          )}

          {/* Autocomplete menu (@mentions and /skills) */}
          {autocomplete && autocompleteItems.length > 0 && (
            <div
              role="listbox"
              aria-label={autocomplete.kind === "mention" ? "Mention a bot" : "Use a skill"}
              className="listbox-in absolute bottom-full left-0 mb-2 w-full max-w-sm rounded-xl bg-surface border border-border-default py-1 overflow-hidden z-20"
              style={{ boxShadow: "var(--shadow-modal)" }}
            >
              <div className="px-3 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-fg-muted border-b border-border-subtle">
                {autocomplete.kind === "mention" ? "Members" : "Skills"}
              </div>
              <div className="max-h-52 overflow-y-auto py-0.5">
                {autocompleteItems.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={idx === activeIndex}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyAutocomplete(item.insert);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left text-xs transition-colors ${
                      idx === activeIndex ? "bg-active text-fg" : "text-fg-secondary hover:bg-hover"
                    }`}
                  >
                    <span className="w-4 text-center shrink-0 font-mono">{item.prefix}</span>
                    <span className="font-mono font-medium text-fg shrink-0">{item.primary}</span>
                    <span className="text-fg-muted truncate">{item.secondary}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-end gap-2 composer rounded-xl bg-surface border border-border-default px-3 py-2 transition-[border-color,box-shadow]">
            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                updateAutocomplete(e.target.value, e.target.selectionStart ?? e.target.value.length);
              }}
              onClick={(e) => {
                const ta = e.currentTarget;
                updateAutocomplete(ta.value, ta.selectionStart ?? ta.value.length);
              }}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              aria-label="Message composer"
              className="flex-1 bg-transparent text-sm text-fg placeholder:text-fg-muted resize-none focus:outline-none leading-relaxed max-h-[180px]"
            />

            <div className="flex items-center gap-1.5 shrink-0">
              {isWorking && draft.trim() ? (
                <>
                  {steerableRun && (
                    <button
                      type="button"
                      onClick={() => void handleSteer()}
                      disabled={sending}
                      title={`Send into the currently running turn (${STEER_KEYS})`}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-35 text-accent-fg text-[12px] font-medium transition-colors cursor-pointer"
                    >
                      <CornerDownRight size={13} strokeWidth={2} />
                      <span>Steer</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSend()}
                    disabled={sending}
                    title="Queue follow-up for after this turn finishes (Enter)"
                    className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[12px] font-medium transition-colors disabled:opacity-35 cursor-pointer ${
                      steerableRun
                        ? "bg-elevated hover:bg-hover text-fg border border-border-default"
                        : "bg-accent hover:bg-accent-hover text-accent-fg"
                    }`}
                  >
                    <ListPlus size={13} strokeWidth={2} />
                    <span>Queue</span>
                  </button>
                </>
              ) : isWorking && !draft.trim() ? (
                <button
                  type="button"
                  onClick={handleStopActive}
                  aria-label="Stop running reply"
                  title="Stop running reply (Esc)"
                  className="w-7 h-7 rounded-lg bg-elevated hover:bg-danger-soft text-fg hover:text-danger-text border border-border-default hover:border-danger-border flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                >
                  <Square size={11} strokeWidth={2} className="fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSend()}
                  disabled={!draft.trim() || sending}
                  aria-label="Send message"
                  className="w-7 h-7 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-35 text-accent-fg flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                >
                  <SendIcon className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between mt-1.5 px-1 text-[11px] text-fg-muted">
            <span>
              {isWorking
                ? steerableRun
                  ? `Enter to queue · ${STEER_KEYS} to steer · Esc to stop`
                  : "Enter to queue follow-up · Esc to stop"
                : "@mention bots · /skills · Enter to send · Shift+Enter for newline"}
            </span>
            {useWindowing && (
              <span className="tabular-nums font-mono text-[10.5px]">
                {messages.length.toLocaleString()} messages
              </span>
            )}
            {!consoleOpen && Object.keys(threadRuns).length > 0 && (
              <button
                type="button"
                onClick={() => setConsoleOpen(true)}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-fg-secondary hover:text-fg hover:bg-hover transition-colors"
              >
                Show activity
              </button>
            )}
          </div>
        </div>
      </div>
      </div>
      {consoleOpen && Object.keys(threadRuns).length > 0 && (
        <RunConsole
          members={members}
          runs={threadRuns}
          events={threadEvents}
          approvals={pendingApprovals}
          onClose={() => setConsoleOpen(false)}
          onStop={handleCancelRun}
        />
      )}
      </div>
    </div>
  );
});
