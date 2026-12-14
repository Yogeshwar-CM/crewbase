import { useState } from "react";
import { motion } from "motion/react";
import {
  AlertCircle,
  Check,
  Copy,
  GitCompareArrows,
  RotateCcw,
} from "lucide-react";
import type { Bot, CrewEvent, Message as ChatMessage, Run, Thread } from "../../types";
import { formatClockTime } from "../../utils";
import { Markdown } from "../Markdown";
import { Orb, botHue, botHueStyle, type OrbState } from "../Orb";
import { ProviderBadge } from "../ProviderBadge";
import {
  Badge,
  Button,
  cn,
  DURATIONS,
  EASE_OUT,
  IconButton,
  useReducedMotion,
} from "../ui";
import { WorkLog } from "./WorkLog";

export interface MessageProps {
  message: ChatMessage;
  thread: Thread;
  bot?: Bot;
  run?: Run;
  events?: CrewEvent[];
  fetchedRunDetail: boolean;
  fetchingRunDetail: boolean;
  animateEnter: boolean;
  canRetry: boolean;
  onRetry: () => void;
  onOpenDiff: (bot: Bot) => void;
  onOpenBotSettings: (bot: Bot) => void;
  onEnsureRunLoaded: (runId: string) => void;
}

export function Message({
  message,
  bot,
  run,
  events,
  fetchedRunDetail,
  fetchingRunDetail,
  animateEnter,
  canRetry,
  onRetry,
  onOpenDiff,
  onOpenBotSettings,
  onEnsureRunLoaded,
}: MessageProps) {
  const [copied, setCopied] = useState(false);
  const reduced = useReducedMotion();

  const enterProps = {
    initial: animateEnter
      ? reduced
        ? { opacity: 0 }
        : { opacity: 0, y: 4 }
      : (false as const),
    animate: { opacity: 1, y: 0 },
    transition: {
      duration: reduced ? DURATIONS.reducedFade : DURATIONS.menu,
      ease: EASE_OUT,
    },
  };

  const handleCopy = async () => {
    if (!message.text) return;
    try {
      await navigator.clipboard.writeText(message.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  // System message
  if (message.role === "system") {
    return (
      <motion.div {...enterProps} className="flex justify-center py-1">
        <div className="max-w-[620px] px-3.5 py-2 rounded-[8px] bg-surface/80 border border-subtle text-[12px] text-secondary text-center leading-relaxed">
          <Markdown text={message.text} className="text-[12px] leading-relaxed text-secondary" />
        </div>
      </motion.div>
    );
  }

  // User message: elevated right-aligned card, max-width 85%
  if (message.role === "user") {
    return (
      <motion.div
        {...enterProps}
        data-message-role="user"
        className="group flex justify-end"
      >
        <div className="max-w-[85%] flex flex-col items-end gap-1">
          <div className="rounded-[12px] bg-bubble-user border border-subtle px-3.5 py-2.5 text-primary">
            <Markdown text={message.text} />
          </div>
          <div className="flex items-center gap-1.5 pr-1 h-5">
            <div className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-[90ms] flex items-center gap-0.5">
              <IconButton
                label={copied ? "Copied message" : "Copy message"}
                tooltip={copied ? "Copied" : "Copy"}
                tooltipSide="top"
                size="xs"
                icon={
                  copied ? (
                    <Check size={12} strokeWidth={2} className="text-success" />
                  ) : (
                    <Copy size={12} strokeWidth={1.75} />
                  )
                }
                onClick={() => void handleCopy()}
              />
            </div>
            <span className="text-[11px] text-muted tabular-nums select-none">
              {formatClockTime(message.createdAt)}
            </span>
          </div>
        </div>
      </motion.div>
    );
  }

  // Bot message: no bubble, 22px Orb, hue-tinted name, time, subtle provider tag
  const isActive = run?.status === "running" || run?.status === "queued";
  const isFailed = run?.status === "failed";
  const isCancelled = run?.status === "cancelled";

  const hue = bot ? botHue(bot) : 265;
  const orbState: OrbState = isActive ? "running" : isFailed ? "failed" : "idle";
  const hasToolEvents = Boolean(events?.some((ev) => ev.type === "tool"));

  return (
    <motion.article
      {...enterProps}
      data-message-role="bot"
      data-bot-handle={bot?.handle}
      style={botHueStyle(hue)}
      className="group relative"
    >
      {/* Header row */}
      <div className="flex items-center gap-2 min-h-[24px] mb-1">
        <button
          type="button"
          onClick={() => bot && onOpenBotSettings(bot)}
          disabled={!bot}
          aria-label={bot ? `Open ${bot.name} settings` : "Bot"}
          className="inline-flex items-center justify-center rounded-full shrink-0 cursor-pointer disabled:cursor-default"
        >
          <Orb seed={bot?.handle ?? "bot"} hue={hue} size={22} state={orbState} />
        </button>

        <span className="text-[13.5px] font-semibold bot-name-tint truncate">
          {bot?.name ?? "Bot"}
        </span>

        <span className="text-[11px] text-muted tabular-nums shrink-0">
          {formatClockTime(message.createdAt)}
        </span>

        {bot && (
          <span className="shrink-0 opacity-85">
            <ProviderBadge provider={bot.provider} compact />
          </span>
        )}

        {isCancelled && (
          <Badge size="xs" variant="neutral">
            Stopped
          </Badge>
        )}

        {/* Hover actions */}
        <div
          className={cn(
            "ml-auto flex items-center gap-0.5 shrink-0 transition-opacity duration-[90ms]",
            "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
          )}
        >
          {message.text && (
            <IconButton
              label={copied ? "Copied message" : "Copy message"}
              tooltip={copied ? "Copied" : "Copy"}
              tooltipSide="top"
              size="xs"
              icon={
                copied ? (
                  <Check size={13} strokeWidth={2} className="text-success" />
                ) : (
                  <Copy size={13} strokeWidth={1.75} />
                )
              }
              onClick={() => void handleCopy()}
            />
          )}

          {canRetry && !isActive && (
            <IconButton
              label={`Retry with ${bot?.name ?? "bot"}`}
              tooltip="Retry"
              tooltipSide="top"
              size="xs"
              icon={<RotateCcw size={13} strokeWidth={1.75} />}
              onClick={onRetry}
            />
          )}

          {bot?.workspace && (
            <IconButton
              label={`Open diff for ${bot.name}'s workspace`}
              tooltip="Open diff"
              tooltipSide="top"
              size="xs"
              icon={<GitCompareArrows size={13} strokeWidth={1.75} />}
              onClick={() => onOpenDiff(bot)}
            />
          )}
        </div>
      </div>

      {/* Body indented cleanly beneath bot name (22px orb + 8px gap = 30px) */}
      <div className="pl-[30px] min-w-0">
        {/* WorkLog: inline live rows while active, collapsed summary when done */}
        {message.runId && (
          <WorkLog
            events={events}
            active={isActive}
            fetched={fetchedRunDetail}
            fetching={fetchingRunDetail}
            onEnsureLoaded={() => onEnsureRunLoaded(message.runId!)}
          />
        )}

        {/* Streaming or final markdown body */}
        {message.text ? (
          <Markdown text={message.text} streaming={isActive} />
        ) : isActive && !hasToolEvents ? (
          <div className="flex items-center gap-2 text-[13px] text-muted py-0.5">
            <span className="working-shimmer">
              {run?.status === "queued" ? "Queued…" : "Thinking…"}
            </span>
          </div>
        ) : isActive ? (
          <Markdown text="" streaming={true} />
        ) : null}

        {/* Failed run callout */}
        {isFailed && (
          <div
            role="alert"
            data-run-failed="true"
            className="mt-2.5 flex items-start justify-between gap-3 px-3.5 py-2.5 rounded-[8px] bg-danger-soft border border-danger-border text-danger-text"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle size={15} strokeWidth={1.75} className="shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[13px] font-medium leading-tight">Run failed</div>
                <div className="mt-1 text-[12px] font-mono opacity-90 break-words leading-relaxed">
                  {run?.error || "The agent exited with an error."}
                </div>
              </div>
            </div>
            {canRetry && (
              <Button
                variant="danger"
                size="sm"
                leftIcon={<RotateCcw size={12} strokeWidth={1.75} />}
                onClick={onRetry}
                className="shrink-0"
              >
                Retry
              </Button>
            )}
          </div>
        )}
      </div>
    </motion.article>
  );
}

export interface OrphanActiveRunItemProps {
  run: Run;
  bot?: Bot;
  events?: CrewEvent[];
  onOpenBotSettings: (bot: Bot) => void;
}

export function OrphanActiveRunItem({
  run,
  bot,
  events,
  onOpenBotSettings,
}: OrphanActiveRunItemProps) {
  const reduced = useReducedMotion();
  const hue = bot ? botHue(bot) : 265;
  const hasToolEvents = Boolean(events?.some((ev) => ev.type === "tool"));

  return (
    <motion.div
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: reduced ? DURATIONS.reducedFade : DURATIONS.menu,
        ease: EASE_OUT,
      }}
      style={botHueStyle(hue)}
    >
      <div className="flex items-center gap-2 min-h-[24px] mb-1">
        <button
          type="button"
          onClick={() => bot && onOpenBotSettings(bot)}
          disabled={!bot}
          aria-label={bot ? `Open ${bot.name} settings` : "Bot"}
          className="inline-flex items-center justify-center rounded-full shrink-0 cursor-pointer disabled:cursor-default"
        >
          <Orb seed={bot?.handle ?? "bot"} hue={hue} size={22} state="running" />
        </button>
        <span className="text-[13.5px] font-semibold bot-name-tint truncate">
          {bot?.name ?? "Bot"}
        </span>
        {bot && (
          <span className="shrink-0 opacity-85">
            <ProviderBadge provider={bot.provider} compact />
          </span>
        )}
      </div>

      <div className="pl-[30px] min-w-0">
        {hasToolEvents ? (
          <WorkLog events={events} active={true} />
        ) : (
          <div className="text-[13px] py-0.5">
            <span className="working-shimmer">
              {run.status === "queued" ? "Queued…" : "Thinking…"}
            </span>
          </div>
        )}
      </div>
    </motion.div>
  );
}
