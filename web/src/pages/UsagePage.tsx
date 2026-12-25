import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { api } from "../api";
import { MenuIcon, RefreshIcon } from "../components/Icons";
import { ProviderBadge } from "../components/ProviderBadge";
import { Orb } from "../components/Orb";
import { useReducedMotion } from "../components/ui";
import type { ProviderId, UsageCounts, UsageSummary } from "../types";
import { formatCost, formatTokens } from "../utils";

const RANGES = [7, 30, 90] as const;
type Range = (typeof RANGES)[number];
type Metric = "runs" | "tokens";

function successRate(c: UsageCounts): string {
  const finished = c.succeeded + c.failed;
  return finished ? `${Math.round((c.succeeded / finished) * 100)}%` : "–";
}

function costLabel(c: UsageCounts): string {
  if (c.costedRuns === 0) return "–";
  return `${formatCost(c.costUsd)}${c.costedRuns < c.runs ? "*" : ""}`;
}

function shortDay(date: string, range: number): string {
  const d = new Date(`${date}T00:00:00`);
  return range === 7
    ? d.toLocaleDateString(undefined, { weekday: "short" })
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Runs (or tokens) per day as bars; failed runs sit on top of succeeded ones. */
function DailyChart({ summary, metric }: { summary: UsageSummary; metric: Metric }) {
  const range = summary.days;
  const reduced = useReducedMotion();
  const [hover, setHover] = useState<number | null>(null);
  const days = summary.daily;
  const value = (d: UsageCounts) => (metric === "runs" ? d.runs : d.inputTokens + d.outputTokens);
  const max = Math.max(1, ...days.map(value));
  const W = 720;
  const H = 160;
  const gap = range === 90 ? 1 : 3;
  const bw = Math.max(2, W / days.length - gap);
  const labelEvery = range === 7 ? 1 : range === 30 ? 5 : 15;
  const hovered = hover !== null ? days[hover] : null;

  return (
    <div className="space-y-2">
      <div className="h-5 text-xs text-fg-secondary tabular-nums">
        {hovered
          ? metric === "runs"
            ? `${shortDay(hovered.date, 30)}: ${hovered.runs} runs, ${hovered.failed} failed`
            : `${shortDay(hovered.date, 30)}: ${formatTokens(hovered.inputTokens)} in, ${formatTokens(hovered.outputTokens)} out`
          : metric === "runs"
            ? "Runs per day"
            : "Tokens per day"}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H + 18}`}
        className="w-full h-auto overflow-visible"
        role="img"
        aria-label={metric === "runs" ? "Runs per day" : "Tokens per day"}
        onMouseLeave={() => setHover(null)}
      >
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={0} x2={W} y1={H - H * f} y2={H - H * f} stroke="var(--border-subtle)" strokeWidth={1} />
        ))}
        {days.map((d, i) => {
          const total = value(d);
          const h = (total / max) * H;
          const failedH = metric === "runs" && d.runs ? (d.failed / d.runs) * h : 0;
          const x = i * (bw + gap);
          return (
            <g key={d.date} onMouseEnter={() => setHover(i)}>
              <rect x={x} y={0} width={bw + gap} height={H} fill="transparent" />
              <motion.rect
                x={x}
                width={bw}
                rx={Math.min(3, bw / 2)}
                fill="var(--chart-ink)"
                opacity={hover === null || hover === i ? 1 : 0.5}
                initial={reduced ? false : { y: H, height: 0 }}
                animate={{ y: H - h, height: h }}
                transition={reduced ? { duration: 0 } : { duration: 0.4, delay: Math.min(i * 0.008, 0.3), ease: [0.16, 1, 0.3, 1] }}
              />
              {failedH > 0 && (
                <motion.rect
                  x={x}
                  width={bw}
                  fill="var(--chart-fail)"
                  opacity={1}
                  initial={reduced ? false : { y: H - h, height: 0 }}
                  animate={{ y: H - h, height: failedH }}
                  transition={reduced ? { duration: 0 } : { duration: 0.4, delay: Math.min(i * 0.008, 0.3) }}
                />
              )}
              {i % labelEvery === 0 && (
                <text x={x + bw / 2} y={H + 14} textAnchor="middle" fontSize={10} fill="var(--text-muted)">
                  {shortDay(d.date, range)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-surface border border-border-subtle px-4 py-3" title={hint}>
      <div className="text-xs text-fg-muted">{label}</div>
      <div className="text-xl font-semibold text-fg mt-0.5 tabular-nums">{value}</div>
    </div>
  );
}

export function UsagePage({ onOpenMobileSidebar }: { onOpenMobileSidebar: () => void }) {
  const [range, setRange] = useState<Range>(30);
  const [metric, setMetric] = useState<Metric>("runs");
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getUsage(range)
      .then((s) => {
        if (!cancelled) setSummary(s);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Couldn't load usage");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [range, tick]);

  const partialCost = useMemo(
    () => Boolean(summary && summary.totals.costedRuns > 0 && summary.totals.costedRuns < summary.totals.runs),
    [summary],
  );

  const t = summary?.totals;

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full bg-app">
      <header className="h-12 px-4 sm:px-6 flex items-center justify-between gap-3 border-b border-border-subtle shrink-0">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            className="md:hidden p-1.5 -ml-1.5 rounded-md text-fg-muted hover:text-fg hover:bg-hover"
            aria-label="Open sidebar"
          >
            <MenuIcon className="w-4 h-4" />
          </button>
          <h1 className="page-title plate text-fg m-0" data-t="Usage">Usage</h1>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-border-default p-0.5" aria-label="Range">
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={range === r}
                onClick={() => setRange(r)}
                className={`px-2.5 py-1 rounded-md text-xs transition-colors ${
                  range === r ? "bg-active text-fg font-medium" : "text-fg-muted hover:text-fg"
                }`}
              >
                {r} days
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setTick((n) => n + 1)}
            aria-label="Refresh"
            className="p-1.5 rounded-md text-fg-muted hover:text-fg hover:bg-hover"
          >
            <RefreshIcon className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-4xl mx-auto space-y-6">
          {error && (
            <div role="alert" className="px-3 py-2 rounded-lg bg-danger-soft border border-danger-border text-xs text-danger-text">
              {error}
            </div>
          )}

          {!summary && !error ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" aria-busy="true">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-[68px] rounded-xl bg-surface border border-border-subtle animate-pulse" />
              ))}
            </div>
          ) : summary && t ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <Stat label="Runs" value={String(t.runs)} hint={`${t.routineRuns} from routines`} />
                <Stat label="Succeeded" value={successRate(t)} hint={`${t.failed} failed`} />
                <Stat label="Tokens" value={formatTokens(t.inputTokens + t.outputTokens)} hint={`${formatTokens(t.inputTokens)} in, ${formatTokens(t.outputTokens)} out`} />
                <Stat
                  label="Reported cost"
                  value={costLabel(t)}
                  hint="What the agent CLIs reported. On a subscription this is an estimate, not a charge."
                />
              </div>

              {t.runs === 0 ? (
                <div className="rounded-xl bg-surface border border-border-subtle p-8 text-center text-sm text-fg-muted">
                  No runs in the last {summary.days} days. Usage shows up here once your bots start working.
                </div>
              ) : (
                <>
                  <section className="rounded-xl bg-surface border border-border-subtle p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-fg m-0">Activity</h2>
                      <div className="inline-flex rounded-md border border-border-subtle p-0.5" aria-label="Chart">
                        {(["runs", "tokens"] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            aria-pressed={metric === m}
                            onClick={() => setMetric(m)}
                            className={`px-2 py-0.5 rounded text-[11px] capitalize transition-colors ${
                              metric === m ? "bg-active text-fg" : "text-fg-muted hover:text-fg"
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                    <DailyChart key={`${summary.days}-${metric}`} summary={summary} metric={metric} />
                  </section>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <section className="rounded-xl bg-surface border border-border-subtle overflow-hidden">
                      <h2 className="text-sm font-semibold text-fg m-0 px-4 pt-3 pb-2">By bot</h2>
                      <table className="w-full text-xs">
                        <thead className="text-fg-muted">
                          <tr className="border-b border-border-subtle">
                            <th className="text-left font-medium px-4 py-1.5">Bot</th>
                            <th className="text-right font-medium px-2 py-1.5">Runs</th>
                            <th className="text-right font-medium px-2 py-1.5">Tokens</th>
                            <th className="text-right font-medium px-4 py-1.5">Cost</th>
                          </tr>
                        </thead>
                        <tbody>
                          {summary.byBot.map((b) => (
                            <tr key={b.botId} className="border-b border-border-subtle last:border-0 hover:bg-hover/50">
                              <td className="px-4 py-2">
                                <span className="inline-flex items-center gap-2.5">
                                  <Orb seed={b.handle} size={30} />
                                  <span>
                                    <span className="text-fg font-medium">{b.name}</span>{" "}
                                    <span className="font-mono text-fg-muted">@{b.handle}</span>
                                  </span>
                                </span>
                              </td>
                              <td className="text-right px-2 tabular-nums">{b.runs}</td>
                              <td className="text-right px-2 tabular-nums">{formatTokens(b.inputTokens + b.outputTokens)}</td>
                              <td className="text-right px-4 tabular-nums">{costLabel(b)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </section>

                    <section className="rounded-xl bg-surface border border-border-subtle overflow-hidden">
                      <h2 className="text-sm font-semibold text-fg m-0 px-4 pt-3 pb-2">By model</h2>
                      <table className="w-full text-xs">
                        <thead className="text-fg-muted">
                          <tr className="border-b border-border-subtle">
                            <th className="text-left font-medium px-4 py-1.5">Model</th>
                            <th className="text-right font-medium px-2 py-1.5">Runs</th>
                            <th className="text-right font-medium px-2 py-1.5">Tokens</th>
                            <th className="text-right font-medium px-4 py-1.5">Cost</th>
                          </tr>
                        </thead>
                        <tbody>
                          {summary.byModel.map((m) => (
                            <tr key={`${m.provider}:${m.model ?? ""}`} className="border-b border-border-subtle last:border-0 hover:bg-hover/50">
                              <td className="px-4 py-2">
                                <span className="inline-flex items-center gap-1.5">
                                  {["claude", "codex", "gemini", "opencode", "mock"].includes(m.provider) ? (
                                    <ProviderBadge provider={m.provider as ProviderId} compact />
                                  ) : (
                                    <span className="text-fg-muted">{m.provider}</span>
                                  )}
                                  <span className="font-mono text-fg">{m.model ?? "default"}</span>
                                </span>
                              </td>
                              <td className="text-right px-2 tabular-nums">{m.runs}</td>
                              <td className="text-right px-2 tabular-nums">{formatTokens(m.inputTokens + m.outputTokens)}</td>
                              <td className="text-right px-4 tabular-nums">{costLabel(m)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </section>
                  </div>

                  <p className="text-[11px] text-fg-muted m-0">
                    Cost is what each agent CLI reported. On a subscription it's an estimate at API prices, not money charged.
                    {partialCost && " * Some runs reported no cost, so these totals are partial."}
                  </p>
                </>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
