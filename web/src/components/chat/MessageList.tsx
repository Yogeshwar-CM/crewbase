import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, Hash, MessageSquare, Sparkles } from "lucide-react";
import type { Bot, CrewEvent, Message as ChatMessage, Run, Skill, Thread } from "../../types";
import { Orb, botHue, botHueStyle } from "../Orb";
import { ProviderBadge } from "../ProviderBadge";
import { cn, DURATIONS, EASE_OUT, Spinner, useReducedMotion } from "../ui";
import { Message, OrphanActiveRunItem } from "./Message";

function getLocalDayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatDayLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86_400_000);

  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return d.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

function DaySeparator({ label }: { label: string }) {
  return (
    <div
      role="separator"
      aria-label={label}
      className="flex items-center gap-3 py-2 select-none"
    >
      <div className="h-px flex-1 bg-subtle" />
      <span className="text-[11px] font-medium text-muted tracking-[0.01em] px-1">
        {label}
      </span>
      <div className="h-px flex-1 bg-subtle" />
    </div>
  );
}

interface EmptySessionProps {
  thread: Thread;
  dmBot: Bot | null;
  members: Bot[];
  skills: Skill[];
  onPickSuggestion: (text: string) => void;
  onFocusComposer: () => void;
}

function EmptySession({
  thread,
  dmBot,
  members,
  skills,
  onPickSuggestion,
  onFocusComposer,
}: EmptySessionProps) {
  const skillsByName = useMemo(() => new Map(skills.map((s) => [s.name, s])), [skills]);

  if (dmBot) {
    const hue = botHue(dmBot);
    const botSkills = dmBot.skills
      .map((name) => skillsByName.get(name))
      .filter((s): s is Skill => Boolean(s))
      .slice(0, 3);

    return (
      <div
        style={botHueStyle(hue)}
        className="flex flex-col items-center justify-center text-center py-16 px-4"
      >
        <div className="mb-5">
          <Orb seed={dmBot.handle} hue={hue} size={112} state="idle" />
        </div>

        <h2 className="m-0 text-empty-title intro-title plate text-primary" data-t={dmBot.name}>{dmBot.name}</h2>

        <div className="mt-1.5 flex items-center justify-center gap-2">
          <span className="text-[12px] font-mono text-muted">@{dmBot.handle}</span>
          <ProviderBadge provider={dmBot.provider} compact />
        </div>

        {dmBot.job && (
          <p className="mt-3 mb-0 max-w-md text-[13.5px] leading-relaxed text-secondary">
            {dmBot.job}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2 max-w-lg">
          {botSkills.map((skill) => (
            <button
              key={skill.name}
              type="button"
              onClick={() => onPickSuggestion(`/${skill.name} `)}
              title={skill.description || `Run /${skill.name}`}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] bg-surface hover:bg-hover border border-subtle hover:border-default text-[12.5px] text-secondary hover:text-primary cursor-pointer transition-colors duration-[90ms]"
            >
              <Sparkles size={13} strokeWidth={1.75} className="text-muted shrink-0" />
              <span className="font-mono font-medium">/{skill.name}</span>
            </button>
          ))}

          <button
            type="button"
            onClick={onFocusComposer}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] bg-surface hover:bg-hover border border-subtle hover:border-default text-[12.5px] text-secondary hover:text-primary cursor-pointer transition-colors duration-[90ms]"
          >
            <MessageSquare size={13} strokeWidth={1.75} className="text-muted shrink-0" />
            <span>Ask anything</span>
          </button>
        </div>
      </div>
    );
  }

  // Channel empty session
  return (
    <div className="flex flex-col items-center justify-center text-center py-16 px-4">
      {members.length > 0 ? (
        <div className="mb-5 flex items-end justify-center">
          {members.slice(0, 5).map((m, i) => (
            <span key={m.id} className="crew-lineup" style={{ zIndex: 5 - i, animationDelay: `${i * 70}ms` }}>
              <Orb seed={m.handle} hue={botHue(m)} size={76} state="idle" title={`${m.name} (@${m.handle})`} />
            </span>
          ))}
        </div>
      ) : (
        <div className="mb-4 w-12 h-12 rounded-full bg-surface border border-subtle flex items-center justify-center text-muted">
          <Hash size={20} strokeWidth={1.75} />
        </div>
      )}

      <h2 className="m-0 text-empty-title intro-title plate text-primary" data-t={`#${thread.name}`}>#{thread.name}</h2>

      <p className="mt-2.5 mb-0 max-w-md text-[13.5px] leading-relaxed text-secondary">
        Mention bots with{" "}
        <code className="px-1.5 py-0.5 rounded-[5px] bg-code-bg border border-subtle font-mono text-[12.5px] text-primary">
          @handle
        </code>{" "}
        to direct tasks. Teammates can mention each other to hand off work.
      </p>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-2 max-w-lg">
        {members.slice(0, 3).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onPickSuggestion(`@${m.handle} `)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] bg-surface hover:bg-hover border border-subtle hover:border-default text-[12.5px] text-secondary hover:text-primary cursor-pointer transition-colors duration-[90ms]"
          >
            <Orb seed={m.handle} hue={botHue(m)} size={14} />
            <span className="font-mono font-medium">@{m.handle}</span>
          </button>
        ))}

        <button
          type="button"
          onClick={onFocusComposer}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] bg-surface hover:bg-hover border border-subtle hover:border-default text-[12.5px] text-secondary hover:text-primary cursor-pointer transition-colors duration-[90ms]"
        >
          <MessageSquare size={13} strokeWidth={1.75} className="text-muted shrink-0" />
          <span>Ask anything</span>
        </button>
      </div>
    </div>
  );
}

export interface MessageListProps {
  thread: Thread;
  dmBot: Bot | null;
  members: Bot[];
  botsById: Map<string, Bot>;
  skills: Skill[];
  messages: ChatMessage[];
  orphanActiveRuns: Run[];
  loading: boolean;
  runsById: Record<string, Run>;
  eventsByRunId: Record<string, CrewEvent[]>;
  fetchedRunDetails: Record<string, boolean>;
  fetchingRunDetails: Record<string, boolean>;
  onRetryMessage: (userText: string, bot?: Bot) => void;
  onOpenDiff: (bot: Bot) => void;
  onOpenBotSettings: (bot: Bot) => void;
  onEnsureRunLoaded: (runId: string) => void;
  onPickSuggestion: (text: string) => void;
  onFocusComposer: () => void;
}

export function MessageList({
  thread,
  dmBot,
  members,
  botsById,
  skills,
  messages,
  orphanActiveRuns,
  loading,
  runsById,
  eventsByRunId,
  fetchedRunDetails,
  fetchingRunDetails,
  onRetryMessage,
  onOpenDiff,
  onOpenBotSettings,
  onEnsureRunLoaded,
  onPickSuggestion,
  onFocusComposer,
}: MessageListProps) {
  const reduced = useReducedMotion();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const [showJumpPill, setShowJumpPill] = useState(false);

  // Track message IDs already present when the thread first paints so we never animate
  // initial history lists, while new incoming messages fade + rise 4px over 140ms.
  const trackedThreadRef = useRef<string>(thread.id);
  const seededIdsRef = useRef<Set<string>>(new Set());
  const seededReadyRef = useRef(false);

  if (trackedThreadRef.current !== thread.id) {
    trackedThreadRef.current = thread.id;
    seededIdsRef.current = new Set(messages.map((m) => m.id));
    seededReadyRef.current = !loading && messages.length > 0;
  } else if (!seededReadyRef.current && !loading) {
    for (const m of messages) seededIdsRef.current.add(m.id);
    seededReadyRef.current = true;
  }

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    isNearBottomRef.current = true;
    setShowJumpPill(false);
  }, []);

  // Snap to bottom when switching threads
  useEffect(() => {
    isNearBottomRef.current = true;
    setShowJumpPill(false);
    const raf = requestAnimationFrame(() => scrollToBottom("auto"));
    return () => cancelAnimationFrame(raf);
  }, [thread.id, scrollToBottom]);

  // Smart autoscroll on new messages / streaming chunks / tool events
  const lastMsg = messages[messages.length - 1];
  const lastRunEventsLen = lastMsg?.runId ? (eventsByRunId[lastMsg.runId]?.length ?? 0) : 0;

  useEffect(() => {
    if (isNearBottomRef.current) {
      const raf = requestAnimationFrame(() => scrollToBottom("auto"));
      return () => cancelAnimationFrame(raf);
    } else if (messages.length > 0) {
      setShowJumpPill(true);
    }
  }, [messages.length, lastMsg?.text, lastRunEventsLen, orphanActiveRuns.length, scrollToBottom]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distance < 80;
    isNearBottomRef.current = near;
    setShowJumpPill(!near && el.scrollHeight > el.clientHeight + 100);
  };

  // Precompute the nearest preceding user message text for each message index (for Retry)
  const prevUserTextByIdx = useMemo(() => {
    const result: (string | null)[] = new Array(messages.length).fill(null);
    let lastUserText: string | null = null;
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      if (msg.role === "user") {
        lastUserText = msg.text;
      } else {
        result[i] = lastUserText;
      }
    }
    return result;
  }, [messages]);

  return (
    <div className="relative flex-1 min-h-0">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="h-full overflow-y-auto"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        {/* Centered column, max-width 760px, 24px gutters */}
        <div className="max-w-[760px] mx-auto px-6 py-5 space-y-5">
          {loading && messages.length === 0 ? (
            <div className="py-16 flex items-center justify-center gap-2 text-ui-sm text-muted">
              <Spinner size={14} />
              <span>Loading messages…</span>
            </div>
          ) : messages.length === 0 && orphanActiveRuns.length === 0 ? (
            <EmptySession
              thread={thread}
              dmBot={dmBot}
              members={members}
              skills={skills}
              onPickSuggestion={onPickSuggestion}
              onFocusComposer={onFocusComposer}
            />
          ) : (
            <>
              {messages.map((msg, idx) => {
                const dayKey = getLocalDayKey(msg.createdAt);
                const prevDayKey = idx > 0 ? getLocalDayKey(messages[idx - 1].createdAt) : "";
                const showDaySeparator = Boolean(dayKey && dayKey !== prevDayKey);

                const bot = msg.botId ? botsById.get(msg.botId) : undefined;
                const run = msg.runId ? runsById[msg.runId] : undefined;
                const events = msg.runId ? eventsByRunId[msg.runId] : undefined;
                const prevUserText = prevUserTextByIdx[idx];
                const animateEnter =
                  seededReadyRef.current && !seededIdsRef.current.has(msg.id);

                return (
                  <Fragment key={msg.id}>
                    {showDaySeparator && (
                      <DaySeparator label={formatDayLabel(msg.createdAt)} />
                    )}
                    <Message
                      message={msg}
                      thread={thread}
                      bot={bot}
                      run={run}
                      events={events}
                      fetchedRunDetail={Boolean(msg.runId && fetchedRunDetails[msg.runId])}
                      fetchingRunDetail={Boolean(msg.runId && fetchingRunDetails[msg.runId])}
                      animateEnter={animateEnter}
                      canRetry={Boolean(prevUserText)}
                      onRetry={() => {
                        if (prevUserText) onRetryMessage(prevUserText, bot);
                      }}
                      onOpenDiff={onOpenDiff}
                      onOpenBotSettings={onOpenBotSettings}
                      onEnsureRunLoaded={onEnsureRunLoaded}
                    />
                  </Fragment>
                );
              })}

              {orphanActiveRuns.map((run) => (
                <OrphanActiveRunItem
                  key={run.id}
                  run={run}
                  bot={botsById.get(run.botId)}
                  events={eventsByRunId[run.id]}
                  onOpenBotSettings={onOpenBotSettings}
                />
              ))}
            </>
          )}
        </div>
      </div>

      {/* Floating "Jump to latest" pill */}
      <AnimatePresence>
        {showJumpPill && (
          <motion.button
            key="jump-to-latest"
            type="button"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
            transition={{
              duration: reduced ? DURATIONS.reducedFade : DURATIONS.menu,
              ease: EASE_OUT,
            }}
            onClick={() => scrollToBottom("smooth")}
            style={{ boxShadow: "var(--shadow-menu)" }}
            className={cn(
              "absolute bottom-3 left-1/2 -translate-x-1/2 z-10",
              "inline-flex items-center gap-1.5 h-7 px-3 rounded-full",
              "bg-surface hover:bg-hover border border-default text-[12px] font-medium text-primary",
              "cursor-pointer transition-colors duration-[90ms]",
            )}
          >
            <ArrowDown size={13} strokeWidth={1.75} />
            <span>Jump to latest</span>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
