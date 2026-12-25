import { useEffect, useState } from "react";
import { useCrewSelector, type AppState } from "../store";
import { describeStep } from "./chat/toolMeta";

export type StepKind = "running" | "queued" | "waiting" | "failed" | "done" | "idle";
export interface BotStep {
  kind: StepKind;
  text: string;
  /** ISO time the current run started, or the last one ended. */
  at: string | null;
}

/** What a bot is doing right now, read from its latest run's events. */
export function selectBotStep(s: AppState, botId: string): string {
  let latest: AppState["runsById"][string] | null = null;
  let active: AppState["runsById"][string] | null = null;
  for (const run of Object.values(s.runsById)) {
    if (run.botId !== botId) continue;
    if ((run.status === "running" || run.status === "queued") && (!active || run.startedAt > active.startedAt)) active = run;
    if (!latest || run.startedAt > latest.startedAt) latest = run;
  }
  const waiting = Object.values(s.approvalsById).some((a) => a.botId === botId && a.status === "pending");
  if (waiting) return `waiting|Waiting for your approval|${active?.startedAt ?? ""}`;
  if (active) {
    if (active.status === "queued") return `queued|Queued|${active.startedAt}`;
    const events = s.eventsByRunId[active.id] ?? [];
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i];
      if (ev.type === "tool") return `running|${describeStep(ev.name, ev.input)}|${active.startedAt}`;
      if (ev.type === "text") return `running|Writing a reply|${active.startedAt}`;
    }
    return `running|Thinking|${active.startedAt}`;
  }
  if (latest?.status === "failed") return `failed|Last run failed|${latest.endedAt ?? latest.startedAt}`;
  if (latest?.status === "succeeded") return `done|Done|${latest.endedAt ?? latest.startedAt}`;
  return "idle||";
}

export function useBotStep(botId: string): BotStep {
  const key = useCrewSelector((s) => selectBotStep(s, botId));
  const [kind, text, at] = key.split("|");
  return { kind: kind as StepKind, text, at: at || null };
}

/** Seconds since `iso`, re-rendering every second while `live` and every 30 seconds otherwise. */
export function useElapsed(iso: string | null, live: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!iso) return;
    const id = window.setInterval(() => setNow(Date.now()), live ? 1000 : 30000);
    return () => window.clearInterval(id);
  }, [live, iso]);
  return iso ? Math.max(0, Math.round((now - Date.parse(iso)) / 1000)) : 0;
}

export function formatAgo(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/** One quiet line under a bot's name: its live step, or when it last finished. */
export function BotStepLine({ botId, className = "" }: { botId: string; className?: string }) {
  const step = useBotStep(botId);
  const live = step.kind === "running" || step.kind === "waiting" || step.kind === "queued";
  const secs = useElapsed(step.at, live);
  if (step.kind === "idle") return null;
  const tone =
    step.kind === "waiting" ? "text-warning-text" : step.kind === "failed" ? "text-danger-text" : live ? "step-live" : "text-muted";
  const time = !step.at ? "" : live ? formatAgo(secs) : secs < 45 ? "just now" : `${formatAgo(secs)} ago`;
  return (
    <span className={`step-text flex items-center gap-1.5 min-w-0 ${tone} ${className}`}>
      {step.kind === "running" && <span className="step-dot" aria-hidden="true" />}
      <span className="truncate">{step.text}</span>
      {time && <span className="shrink-0 tabular-nums text-muted">{time}</span>}
    </span>
  );
}
