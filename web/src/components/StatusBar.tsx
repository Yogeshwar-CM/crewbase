import { useEffect, useMemo, useState } from "react";
import { Check, Clock, Minus, ShieldAlert, Square } from "lucide-react";
import type { SseStatus } from "../api";
import { crewStore, formatSessionTitle } from "../store";
import type { ApprovalRequest, Bot, ProviderInfo, RoutineView, Run, Thread, UpdateInfo } from "../types";
import { formatRelativeTime } from "../utils";
import { Orb, botHue } from "./Orb";
import { ProviderLogo } from "./ProviderBadge";
import { Button, Popover, Spinner, Tooltip, cn } from "./ui";

export interface StatusBarProps {
  sseStatus: SseStatus;
  runsById: Record<string, Run>;
  bots: Bot[];
  threads: Thread[];
  routines: RoutineView[];
  providers: ProviderInfo[];
  /** Pending tool approvals across every thread. */
  approvals?: ApprovalRequest[];
  version: string;
  update?: UpdateInfo | null;
  onOpenUpdate?: () => void;
  onSelectThread: (threadId: string) => void;
  onOpenRoutines: () => void;
  onOpenSettings: () => void;
}

function formatElapsedCompact(startedAt: string, nowMs: number): string {
  const start = new Date(startedAt).getTime();
  if (Number.isNaN(start)) return "0:00";
  const sec = Math.max(0, Math.floor((nowMs - start) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function StatusBar({
  sseStatus,
  runsById,
  bots,
  threads,
  routines,
  providers,
  approvals = [],
  version,
  update,
  onOpenUpdate,
  onSelectThread,
  onOpenRoutines,
  onOpenSettings,
}: StatusBarProps) {
  const [runsOpen, setRunsOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const activeRuns = useMemo(
    () =>
      Object.values(runsById)
        .filter((r) => r.status === "running" || r.status === "queued")
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt)),
    [runsById],
  );

  // Tick every 1s while runs popover is open or approvals are counting down; else every 30s for routine countdown
  useEffect(() => {
    const interval = (activeRuns.length > 0 && runsOpen) || approvals.length > 0 ? 1000 : 30_000;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), interval);
    return () => window.clearInterval(id);
  }, [activeRuns.length, runsOpen, approvals.length]);

  // The request that will be denied first, so the countdown shows the most urgent one.
  const urgentApproval = useMemo(
    () =>
      [...approvals].sort((a, b) => (a.expiresAt ?? a.createdAt).localeCompare(b.expiresAt ?? b.createdAt))[0] ?? null,
    [approvals],
  );
  const approvalSecondsLeft = urgentApproval?.expiresAt
    ? Math.max(0, Math.round((new Date(urgentApproval.expiresAt).getTime() - nowMs) / 1000))
    : null;

  const botsById = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots]);
  const threadsById = useMemo(() => new Map(threads.map((t) => [t.id, t])), [threads]);

  const nextRoutine = useMemo(() => {
    const upcoming = routines
      .filter((r) => r.enabled && r.nextRunAt)
      .map((r) => ({ routine: r, ts: new Date(r.nextRunAt!).getTime() }))
      .filter((item) => Number.isFinite(item.ts) && item.ts >= nowMs - 60_000)
      .sort((a, b) => a.ts - b.ts);
    return upcoming[0]?.routine ?? null;
  }, [routines, nowMs]);

  const realProviders = useMemo(
    () => providers.filter((p) => p.id !== "mock"),
    [providers],
  );

  const connectionDot =
    sseStatus === "connected"
      ? "bg-success"
      : sseStatus === "reconnecting" || sseStatus === "connecting"
        ? "bg-warning animate-pulse motion-reduce:animate-none"
        : "bg-muted/50";

  const connectionLabel =
    sseStatus === "connected"
      ? "Connected"
      : sseStatus === "reconnecting"
        ? "Reconnecting"
        : sseStatus === "connecting"
          ? "Connecting"
          : "Disconnected";

  return (
    <footer
      aria-label="Status bar"
      className="h-6 shrink-0 border-t border-subtle bg-sidebar px-3 flex items-center justify-between gap-3 text-[11px] text-muted select-none tabular-nums"
    >
      {/* Left: Connection + Running Popover + Next Routine */}
      <div className="flex items-center gap-3 min-w-0">
        <span className="inline-flex items-center gap-1.5 shrink-0">
          <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", connectionDot)} />
          <span className="text-secondary">{connectionLabel}</span>
        </span>

        <span className="w-px h-3 bg-subtle shrink-0" aria-hidden="true" />

        <Popover
          open={runsOpen}
          onOpenChange={setRunsOpen}
          side="top"
          align="start"
          aria-label="Active runs"
          className="w-[300px]"
          trigger={
            <button
              type="button"
              className={cn(
                "inline-flex items-center gap-1.5 px-1.5 -mx-1.5 h-[18px] rounded-[4px] transition-colors duration-[90ms] cursor-pointer shrink-0",
                activeRuns.length > 0
                  ? "text-primary font-medium hover:bg-hover"
                  : "text-muted hover:text-secondary hover:bg-hover",
              )}
            >
              {activeRuns.length > 0 && <Spinner size={10} />}
              <span>
                {activeRuns.length > 0 ? `${activeRuns.length} running` : "0 running"}
              </span>
            </button>
          }
        >
          {({ close }) => (
            <div className="p-2">
              <div className="px-1.5 pb-1.5 mb-1 border-b border-subtle flex items-center justify-between">
                <span className="text-meta text-muted">Active runs</span>
                <span className="text-[11px] text-muted tabular-nums">{activeRuns.length}</span>
              </div>
              {activeRuns.length === 0 ? (
                <div className="px-2 py-4 text-center text-[12px] text-muted">
                  All bots are idle.
                </div>
              ) : (
                <div className="space-y-1 max-h-64 overflow-y-auto">
                  {activeRuns.map((run) => {
                    const bot = botsById.get(run.botId);
                    const thread = threadsById.get(run.threadId);
                    const label = thread ? formatSessionTitle(thread, bot) : "Session";
                    return (
                      <div
                        key={run.id}
                        className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-[6px] hover:bg-hover transition-colors duration-[90ms]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectThread(run.threadId);
                            close();
                          }}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <Orb
                            seed={bot?.handle ?? run.botId}
                            hue={bot ? botHue(bot) : undefined}
                            size={16}
                            state="running"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-[12px] font-medium text-primary truncate leading-tight">
                              {bot?.name ?? "Bot"}
                            </div>
                            <div className="text-[11px] text-muted truncate leading-tight">
                              {label} · {formatElapsedCompact(run.startedAt, nowMs)}
                            </div>
                          </div>
                        </button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => void crewStore.cancelRun(run.id)}
                          leftIcon={<Square size={10} strokeWidth={2} className="fill-current" />}
                          className="h-6 px-2 text-[11px]"
                        >
                          Stop
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </Popover>

        {urgentApproval && (
          <>
            <span className="w-px h-3 bg-subtle shrink-0" aria-hidden="true" />
            <button
              type="button"
              onClick={() => onSelectThread(urgentApproval.threadId)}
              className="callout-in inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-[5px] bg-warning-soft border border-warning-border text-warning-text font-medium hover:brightness-110 transition-[filter] duration-[90ms] cursor-pointer"
              title={`${botsById.get(urgentApproval.botId)?.name ?? "A bot"} wants to: ${urgentApproval.summary}`}
            >
              <ShieldAlert size={11} strokeWidth={2} className="shrink-0" />
              <span>
                {approvals.length} waiting for your OK
                {approvalSecondsLeft !== null &&
                  ` · ${Math.floor(approvalSecondsLeft / 60)}:${String(approvalSecondsLeft % 60).padStart(2, "0")}`}
              </span>
            </button>
          </>
        )}

        {nextRoutine && (
          <>
            <span className="w-px h-3 bg-subtle shrink-0 hidden sm:block" aria-hidden="true" />
            <button
              type="button"
              onClick={onOpenRoutines}
              className="hidden sm:inline-flex items-center gap-1.5 min-w-0 truncate hover:text-primary transition-colors duration-[90ms] cursor-pointer"
              title={`Next routine: ${nextRoutine.name}`}
            >
              <Clock size={11} strokeWidth={1.75} className="shrink-0 text-muted" />
              <span className="truncate">
                {nextRoutine.name} {formatRelativeTime(nextRoutine.nextRunAt, nowMs)}
              </span>
            </button>
          </>
        )}
      </div>

      {/* Right: Detected Providers + Version */}
      <div className="flex items-center gap-2.5 shrink-0">
        {realProviders.length > 0 && !realProviders.some((p) => p.installed) && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="hidden md:inline-flex items-center gap-1 px-1 py-0.5 rounded-[4px] text-muted hover:text-secondary hover:bg-hover transition-colors duration-[90ms] cursor-pointer"
            title="Install Claude Code, Codex, Gemini CLI or opencode to run real bots"
          >
            No agent CLIs found
          </button>
        )}
        {realProviders.some((p) => p.installed) && (
          <div className="hidden md:flex items-center gap-2">
            {realProviders.filter((p) => p.installed).map((p) => (
              <Tooltip
                key={p.id}
                side="top"
                content={
                  p.installed
                    ? `${p.label}${p.version ? ` (${p.version})` : " installed"}`
                    : `${p.label} not detected — ${p.hint}`
                }
              >
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className={cn(
                    "inline-flex items-center gap-1 px-1 py-0.5 rounded-[4px] hover:bg-hover transition-colors duration-[90ms] cursor-pointer",
                    p.installed ? "text-secondary" : "text-muted/60",
                  )}
                >
                  <ProviderLogo provider={p.id} className="w-3 h-3" />
                  <span className="hidden lg:inline">{p.id}</span>
                  {p.installed ? (
                    <Check size={10.5} strokeWidth={2.2} className="text-success-text" />
                  ) : (
                    <Minus size={10.5} strokeWidth={2} className="text-muted/50" />
                  )}
                </button>
              </Tooltip>
            ))}
          </div>
        )}

        <span className="w-px h-3 bg-subtle hidden md:block" aria-hidden="true" />

        {update?.newer && update.latest && onOpenUpdate ? (
          <button
            type="button"
            onClick={onOpenUpdate}
            title={`Crewbase ${update.latest} is out. You have ${version}.`}
            className="pill-in inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-accent-soft text-accent-text text-[10.5px] font-medium hover:brightness-110 transition-[filter]"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" aria-hidden="true" />
            Update to v{update.latest}
          </button>
        ) : (
          <span className="font-mono text-[10.5px] text-muted/85">v{version}</span>
        )}
      </div>
    </footer>
  );
}
