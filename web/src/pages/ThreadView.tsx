import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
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
import { BotAvatar, botHue, botHueStyle } from "../components/BotAvatar";
import { ProviderBadge } from "../components/ProviderBadge";
import { CollapsedToolCalls, LiveToolCalls } from "../components/ToolCalls";
import { crewStore } from "../store";
import type { Bot, CrewEvent, Message, Run, Skill, Thread } from "../types";
import { formatClockTime, formatCost, formatTokens } from "../utils";

interface ThreadViewProps {
  thread: Thread;
  bots: Bot[];
  skills: Skill[];
  messages: Message[];
  loading: boolean;
  runsById: Record<string, Run>;
  eventsByRunId: Record<string, CrewEvent[]>;
  fetchedRunDetails: Record<string, boolean>;
  embedded?: boolean;
  onOpenMobileSidebar: () => void;
  onOpenBotSettings: (bot: Bot) => void;
  onOpenChannelSettings: (thread: Thread) => void;
}

type AutocompleteState =
  | { kind: "mention"; start: number; end: number; query: string }
  | { kind: "skill"; start: number; end: number; query: string }
  | null;

export function ThreadView({
  thread,
  bots,
  skills,
  messages,
  loading,
  runsById,
  eventsByRunId,
  fetchedRunDetails,
  embedded = false,
  onOpenMobileSidebar,
  onOpenBotSettings,
  onOpenChannelSettings,
}: ThreadViewProps) {
  const botsById = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots]);

  const members = useMemo(
    () => thread.botIds.map((id) => botsById.get(id)).filter((b): b is Bot => Boolean(b)),
    [thread.botIds, botsById],
  );
  const dmBot = thread.kind === "dm" ? members[0] ?? null : null;

  // Load thread messages & runs when switching threads
  useEffect(() => {
    void crewStore.loadThread(thread.id);
  }, [thread.id]);

  // Queued / running runs in this thread that don't yet have a message row
  const orphanActiveRuns = useMemo(() => {
    const messageRunIds = new Set(messages.map((m) => m.runId).filter(Boolean));
    return Object.values(runsById)
      .filter(
        (r) =>
          r.threadId === thread.id &&
          (r.status === "queued" || r.status === "running") &&
          !messageRunIds.has(r.id),
      )
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  }, [runsById, thread.id, messages]);

  // Autoscroll logic
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const [showJumpButton, setShowJumpButton] = useState(false);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    isNearBottomRef.current = true;
    setShowJumpButton(false);
  }, []);

  // Reset scroll to bottom when changing thread
  useEffect(() => {
    isNearBottomRef.current = true;
    setShowJumpButton(false);
    requestAnimationFrame(() => scrollToBottom("auto"));
  }, [thread.id, scrollToBottom]);

  // Track streaming updates to autoscroll if user hasn't scrolled up
  const lastMsg = messages[messages.length - 1];
  const lastRunEventsLen = lastMsg?.runId ? (eventsByRunId[lastMsg.runId]?.length ?? 0) : 0;

  useEffect(() => {
    if (isNearBottomRef.current) {
      requestAnimationFrame(() => scrollToBottom("auto"));
    } else if (messages.length > 0) {
      setShowJumpButton(true);
    }
  }, [messages.length, lastMsg?.text, lastRunEventsLen, orphanActiveRuns.length, scrollToBottom]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distance < 80;
    isNearBottomRef.current = near;
    if (near) setShowJumpButton(false);
  };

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
  }, [thread.id]);

  const updateAutocomplete = (value: string, caret: number) => {
    const before = value.slice(0, caret);

    // `/` at the start of the composer (first token, no spaces yet)
    if (before.startsWith("/") && !/\s/.test(before)) {
      setAutocomplete({ kind: "skill", start: 0, end: caret, query: before.slice(1).toLowerCase() });
      setActiveIndex(0);
      return;
    }

    // `@` preceded by start of string or whitespace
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
        prefix: "✦",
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
    const ok = await crewStore.sendMessage(thread.id, trimmed);
    setSending(false);
    if (!ok) {
      setDraft(prev);
    }
    textareaRef.current?.focus();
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

    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleReset = async () => {
    if (resetting) return;
    setResetting(true);
    try {
      await crewStore.resetThread(thread.id);
    } finally {
      setResetting(false);
    }
  };

  const placeholder =
    thread.kind === "dm" && dmBot
      ? `Message ${dmBot.name}…`
      : `Message #${thread.name} (use @handle to direct a bot)…`;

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
              <div className="hidden sm:flex items-center gap-1.5 pl-2 border-l border-border-subtle">
                {members.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onOpenBotSettings(m)}
                    title={`${m.name} (@${m.handle}) — click for settings`}
                    className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md bg-elevated hover:bg-hover border border-border-subtle text-xs text-fg-secondary transition-colors"
                  >
                    <BotAvatar icon={m.emoji} name={m.name} provider={m.provider} size="sm" className="border-0 bg-transparent" />
                    <span className="text-[11px] font-mono hidden md:inline">@{m.handle}</span>
                  </button>
                ))}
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

      {/* Message List */}
      <div className="relative flex-1 min-h-0">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="h-full overflow-y-auto px-4 sm:px-6 py-5"
        >
          <div className="max-w-3xl mx-auto space-y-4">
            {loading && messages.length === 0 ? (
              <div className="py-12 text-center text-xs text-fg-muted">Loading messages…</div>
            ) : messages.length === 0 && orphanActiveRuns.length === 0 ? (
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
                {messages.map((msg) => {
                  if (msg.role === "system") {
                    return (
                      <div key={msg.id} className="flex justify-center py-1">
                        <span className="px-3 py-1 rounded-full bg-elevated/80 border border-border-subtle text-[11.5px] text-fg-muted text-center">
                          {msg.text}
                        </span>
                      </div>
                    );
                  }

                  if (msg.role === "user") {
                    return (
                      <div key={msg.id} className="flex justify-end">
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

                  // Bot message
                  const bot = msg.botId ? botsById.get(msg.botId) : undefined;
                  const run = msg.runId ? runsById[msg.runId] : undefined;
                  const events = msg.runId ? eventsByRunId[msg.runId] : undefined;
                  const isActive = run?.status === "running" || run?.status === "queued";
                  const isFailed = run?.status === "failed";
                  const isCancelled = run?.status === "cancelled";
                  const hue = botHue({ handle: bot?.handle || bot?.name, emoji: bot?.emoji });

                  return (
                    <div key={msg.id} className="flex items-start gap-3 group" style={botHueStyle(hue)}>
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
                          <span className="text-[13.5px] font-semibold bot-name-tint">
                            {bot?.name ?? "Bot"}
                          </span>
                          {bot && (
                            <span className="text-xs font-mono text-fg-muted">@{bot.handle}</span>
                          )}
                          <span className="text-[11px] text-fg-muted">
                            {formatClockTime(msg.createdAt)}
                          </span>
                          {isCancelled && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-elevated text-fg-muted">
                              Cancelled
                            </span>
                          )}
                          {!isActive && run && (run.inputTokens != null || run.costUsd != null) && (
                            <span className="text-[10.5px] font-mono text-fg-muted opacity-0 group-hover:opacity-100 transition-opacity ml-auto">
                              {formatTokens(run.inputTokens)} in · {formatTokens(run.outputTokens)}{" "}
                              out
                              {run.costUsd != null && run.costUsd > 0
                                ? ` · ${formatCost(run.costUsd)}`
                                : ""}
                            </span>
                          )}
                        </div>

                        {/* Message body */}
                        {msg.text ? <Markdown text={msg.text} /> : null}

                        {/* Active run state */}
                        {isActive && run && (
                          <div className="mt-2 space-y-1.5">
                            <div className="flex items-center gap-2.5">
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                                <span className="w-1.5 h-1.5 rounded-full bot-accent-line animate-pulse" />
                                <span className="working-shimmer">
                                  {run.status === "queued" ? "queued…" : "working…"}
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() => void crewStore.cancelRun(run.id)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-elevated hover:bg-danger-soft text-fg-secondary hover:text-danger-text border border-border-default hover:border-danger-border text-[11px] font-medium transition-colors"
                              >
                                <StopIcon className="w-3 h-3" />
                                <span>Stop</span>
                              </button>
                            </div>
                            <LiveToolCalls events={events} />
                          </div>
                        )}

                        {/* Failed run callout */}
                        {isFailed && (
                          <div
                            role="alert"
                            className="mt-2 flex items-start gap-2 px-3 py-2 rounded-lg bg-danger-soft border border-danger-border text-xs text-danger-text"
                          >
                            <AlertIcon className="w-4 h-4 shrink-0 mt-0.5" />
                            <div className="min-w-0 break-words">
                              <span className="font-semibold">Run failed: </span>
                              <span>{run?.error || "Unknown error"}</span>
                            </div>
                          </div>
                        )}

                        {/* Completed tool calls collapsed */}
                        {!isActive && msg.runId && (
                          <CollapsedToolCalls
                            events={events}
                            fetched={Boolean(fetchedRunDetails[msg.runId])}
                            onEnsureLoaded={() => void crewStore.fetchRunDetail(msg.runId!)}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Queued runs not yet attached to a message */}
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
                            onClick={() => void crewStore.cancelRun(run.id)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-elevated hover:bg-danger-soft text-fg-secondary hover:text-danger-text border border-border-default hover:border-danger-border text-[11px] font-medium transition-colors"
                          >
                            <StopIcon className="w-3 h-3" />
                            <span>Stop</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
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

      {/* Composer */}
      <div className="px-4 sm:px-6 pb-4 pt-2 border-t border-border-subtle bg-app shrink-0">
        <div className="max-w-3xl mx-auto relative">
          {/* Autocomplete menu (@mentions and /skills) */}
          {autocomplete && autocompleteItems.length > 0 && (
            <div
              role="listbox"
              aria-label={autocomplete.kind === "mention" ? "Mention a bot" : "Use a skill"}
              className="absolute bottom-full left-0 mb-2 w-full max-w-sm rounded-xl bg-surface border border-border-default py-1 overflow-hidden z-20"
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
                    <span className="w-4 text-center shrink-0">{item.prefix}</span>
                    <span className="font-mono font-medium text-fg shrink-0">{item.primary}</span>
                    <span className="text-fg-muted truncate">{item.secondary}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-end gap-2 rounded-xl bg-surface border border-border-default focus-within:border-accent px-3 py-2 transition-colors">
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
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={!draft.trim() || sending}
              aria-label="Send message"
              className="w-7 h-7 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-35 text-accent-fg flex items-center justify-center shrink-0 transition-colors"
            >
              <SendIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center justify-between mt-1.5 px-1 text-[11px] text-fg-muted">
            <span>@mention bots · /skills · Enter to send · Shift+Enter for newline</span>
          </div>
        </div>
      </div>
    </div>
  );
}
