import { useState } from "react";
import { Check, Copy, FileText, Folder, Shield, Wrench } from "lucide-react";
import { formatSessionTitle, useCrewStore } from "../../store";
import type { Bot } from "../../types";
import { Orb, botHue, botHueStyle } from "../Orb";
import { ProviderBadge } from "../ProviderBadge";
import { Badge, Button, EmptyState, IconButton } from "../ui";

export interface InspectorContentProps {
  threadId: string | null;
  onOpenBotSettings?: (bot: Bot) => void;
}

/**
 * Placeholder Inspector body for Phase A. Agent B will replace/flesh out
 * the live run telemetry, expandable tool timeline, and MEMORY.md preview.
 */
export function InspectorContent({ threadId, onOpenBotSettings }: InspectorContentProps) {
  const state = useCrewStore();
  const [copiedPath, setCopiedPath] = useState(false);

  const thread = threadId ? state.threads.find((t) => t.id === threadId) ?? null : null;
  const bot =
    thread?.kind === "dm" && thread.botIds[0]
      ? state.bots.find((b) => b.id === thread.botIds[0]) ?? null
      : null;

  if (!thread) {
    return (
      <EmptyState
        compact
        title="No active chat"
        description="Focus a chat pane to inspect the bot, run telemetry, tool timeline, and memory."
        className="h-full"
      />
    );
  }

  if (!bot) {
    const members = thread.botIds
      .map((id) => state.bots.find((b) => b.id === id))
      .filter((b): b is Bot => Boolean(b));
    return (
      <div className="p-3.5 space-y-4">
        <div className="rounded-[8px] bg-surface border border-subtle p-3 space-y-2">
          <div className="text-meta text-muted">Channel</div>
          <div className="text-[14px] font-semibold text-primary">#{thread.name}</div>
          <div className="text-ui-sm text-secondary">
            {members.length} {members.length === 1 ? "member" : "members"}
          </div>
          {members.length > 0 && (
            <div className="pt-1 flex flex-wrap gap-1.5">
              {members.map((m) => (
                <span
                  key={m.id}
                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[6px] bg-elevated border border-subtle text-[12px] text-primary"
                >
                  <Orb seed={m.handle} hue={botHue(m)} size={14} />
                  <span>{m.name}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  const hue = botHue(bot);
  const runs = Object.values(state.runsById)
    .filter((r) => r.threadId === thread.id)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const latestRun = runs[0] ?? null;
  const isRunning = latestRun?.status === "running" || latestRun?.status === "queued";

  const copyWorkspace = async () => {
    try {
      await navigator.clipboard.writeText(bot.workspace);
      setCopiedPath(true);
      window.setTimeout(() => setCopiedPath(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="p-3.5 space-y-3.5 overflow-y-auto h-full" style={botHueStyle(hue)}>
      {/* Bot identity card */}
      <section className="rounded-[8px] bg-surface border border-subtle p-3.5 space-y-3">
        <div className="flex items-start gap-3">
          <Orb
            seed={bot.handle}
            hue={hue}
            size={40}
            state={isRunning ? "running" : latestRun?.status === "failed" ? "failed" : "idle"}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h3 className="m-0 text-[14px] font-semibold text-primary truncate">{bot.name}</h3>
            </div>
            <div className="text-[12px] font-mono text-muted truncate">
              @{bot.handle} · {formatSessionTitle(thread, bot)}
            </div>
          </div>
        </div>

        <p className="m-0 text-ui-sm text-secondary leading-relaxed">{bot.job}</p>

        <div className="flex flex-wrap items-center gap-1.5">
          <ProviderBadge provider={bot.provider} compact />
          {bot.model && (
            <Badge size="xs" variant="neutral" className="font-mono">
              {bot.model}
            </Badge>
          )}
          <Badge
            size="xs"
            variant={bot.permission === "full" ? "warning" : "neutral"}
          >
            <Shield size={10} strokeWidth={1.75} />
            <span>{bot.permission}</span>
          </Badge>
        </div>

        <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-[6px] bg-app border border-subtle">
          <div className="flex items-center gap-1.5 min-w-0 text-[11.5px] font-mono text-secondary">
            <Folder size={12} strokeWidth={1.75} className="text-muted shrink-0" />
            <span className="truncate" title={bot.workspace}>
              {bot.workspace}
            </span>
          </div>
          <IconButton
            label="Copy workspace path"
            tooltip={copiedPath ? "Copied" : "Copy path"}
            size="xs"
            icon={
              copiedPath ? (
                <Check size={12} strokeWidth={2} className="text-success-text" />
              ) : (
                <Copy size={12} strokeWidth={1.75} />
              )
            }
            onClick={() => void copyWorkspace()}
          />
        </div>

        {onOpenBotSettings && (
          <Button
            variant="secondary"
            size="sm"
            className="w-full"
            onClick={() => onOpenBotSettings(bot)}
          >
            Configure bot
          </Button>
        )}
      </section>

      {/* Current / last run summary */}
      <section className="rounded-[8px] bg-surface border border-subtle p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-meta text-muted">Run</span>
          {latestRun && (
            <Badge
              size="xs"
              variant={
                latestRun.status === "succeeded"
                  ? "success"
                  : latestRun.status === "failed"
                    ? "danger"
                    : latestRun.status === "running" || latestRun.status === "queued"
                      ? "brand"
                      : "neutral"
              }
              dot
            >
              {latestRun.status}
            </Badge>
          )}
        </div>
        {latestRun ? (
          <div className="grid grid-cols-2 gap-2 text-[12px] tabular-nums">
            <div className="rounded-[6px] bg-app border border-subtle px-2.5 py-1.5">
              <div className="text-[10.5px] text-muted">Tokens</div>
              <div className="font-mono text-primary">
                {latestRun.inputTokens != null || latestRun.outputTokens != null
                  ? `${(latestRun.inputTokens ?? 0) + (latestRun.outputTokens ?? 0)}`
                  : "—"}
              </div>
            </div>
            <div className="rounded-[6px] bg-app border border-subtle px-2.5 py-1.5">
              <div className="text-[10.5px] text-muted">Cost</div>
              <div className="font-mono text-primary">
                {latestRun.costUsd != null ? `$${latestRun.costUsd.toFixed(4)}` : "—"}
              </div>
            </div>
          </div>
        ) : (
          <div className="text-ui-sm text-muted">No runs in this session yet.</div>
        )}
      </section>

      {/* Tool timeline slot */}
      <section className="rounded-[8px] bg-surface border border-subtle p-3 space-y-1.5">
        <div className="flex items-center gap-1.5 text-meta text-muted">
          <Wrench size={12} strokeWidth={1.75} />
          <span>Tool timeline</span>
        </div>
        <div className="text-ui-sm text-muted">
          Tool call activity for this session appears here.
        </div>
      </section>

      {/* Memory slot */}
      <section className="rounded-[8px] bg-surface border border-subtle p-3 space-y-1.5">
        <div className="flex items-center gap-1.5 text-meta text-muted">
          <FileText size={12} strokeWidth={1.75} />
          <span>MEMORY.md</span>
        </div>
        <div className="text-ui-sm text-muted">
          Persistent bot memory preview.
        </div>
      </section>
    </div>
  );
}
