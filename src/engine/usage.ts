import type { Store } from "../core/db.js";

export interface UsageCounts {
  runs: number;
  succeeded: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  /** Sum of the cost the CLIs reported. Subscription plans often report an API-price estimate, not a charge. */
  costUsd: number;
  /** Runs that reported a cost, so the UI can say when the total is partial. */
  costedRuns: number;
}

export interface UsageDay extends UsageCounts {
  /** Local calendar day, YYYY-MM-DD. */
  date: string;
}

export interface UsageByBot extends UsageCounts {
  botId: string;
  handle: string;
  name: string;
}

export interface UsageByModel extends UsageCounts {
  provider: string;
  model: string | null;
}

export interface UsageSummary {
  since: string;
  until: string;
  days: number;
  totals: UsageCounts & { messages: number; activeBots: number; routineRuns: number };
  daily: UsageDay[];
  byBot: UsageByBot[];
  byModel: UsageByModel[];
}

interface RunRow {
  bot_id: string;
  routine_id: string | null;
  status: string;
  input_tokens: number | null;
  output_tokens: number | null;
  cost_usd: number | null;
  started_at: string;
  run_provider: string | null;
  run_model: string | null;
  bot_provider: string | null;
  bot_model: string | null;
  handle: string | null;
  name: string | null;
}

const empty = (): UsageCounts => ({ runs: 0, succeeded: 0, failed: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, costedRuns: 0 });

function add(into: UsageCounts, row: RunRow): void {
  into.runs++;
  if (row.status === "succeeded") into.succeeded++;
  if (row.status === "failed") into.failed++;
  into.inputTokens += row.input_tokens ?? 0;
  into.outputTokens += row.output_tokens ?? 0;
  if (row.cost_usd != null) {
    into.costUsd += row.cost_usd;
    into.costedRuns++;
  }
}

/** YYYY-MM-DD of `date` in a zone `offsetMinutes` east of UTC (IST is +330). */
export function localDay(date: Date, offsetMinutes: number): string {
  return new Date(date.getTime() + offsetMinutes * 60_000).toISOString().slice(0, 10);
}

/**
 * Usage over the last `days` local days, including today.
 * `offsetMinutes` is the viewer's UTC offset (east positive), so days line up with their calendar.
 */
export function usageSummary(store: Store, opts: { days?: number; offsetMinutes?: number; now?: Date } = {}): UsageSummary {
  const days = Math.min(Math.max(Math.floor(opts.days ?? 30), 1), 366);
  const offset = Math.min(Math.max(Math.round(opts.offsetMinutes ?? 0), -14 * 60), 14 * 60);
  const now = opts.now ?? new Date();

  // Start of the first local day, expressed in UTC.
  const todayLocal = localDay(now, offset);
  const startLocalMs = Date.parse(`${todayLocal}T00:00:00Z`) - (days - 1) * 86_400_000;
  const since = new Date(startLocalMs - offset * 60_000);

  const rows = store.db
    .prepare(
      `select r.bot_id, r.routine_id, r.status, r.input_tokens, r.output_tokens, r.cost_usd, r.started_at,
              r.provider as run_provider, r.model as run_model,
              b.provider as bot_provider, b.model as bot_model, b.handle, b.name
         from runs r left join bots b on b.id = r.bot_id
        where r.started_at >= ?
        order by r.started_at`,
    )
    .all(since.toISOString()) as unknown as RunRow[];

  const messages = Number(
    (store.db.prepare("select count(*) as n from messages where role = 'user' and created_at >= ?").get(since.toISOString()) as { n: number })
      .n,
  );

  const daily = new Map<string, UsageDay>();
  for (let i = 0; i < days; i++) {
    const date = new Date(startLocalMs + i * 86_400_000).toISOString().slice(0, 10);
    daily.set(date, { date, ...empty() });
  }
  const byBot = new Map<string, UsageByBot>();
  const byModel = new Map<string, UsageByModel>();
  const totals = { ...empty(), messages, activeBots: 0, routineRuns: 0 };

  for (const row of rows) {
    add(totals, row);
    if (row.routine_id) totals.routineRuns++;
    const day = daily.get(localDay(new Date(row.started_at), offset));
    if (day) add(day, row);

    let bot = byBot.get(row.bot_id);
    if (!bot) {
      bot = { botId: row.bot_id, handle: row.handle ?? "deleted", name: row.name ?? "Deleted bot", ...empty() };
      byBot.set(row.bot_id, bot);
    }
    add(bot, row);

    const provider = row.run_provider ?? row.bot_provider ?? "unknown";
    const model = row.run_provider ? row.run_model : row.bot_model;
    const key = `${provider}\u0000${model ?? ""}`;
    let m = byModel.get(key);
    if (!m) {
      m = { provider, model: model ?? null, ...empty() };
      byModel.set(key, m);
    }
    add(m, row);
  }
  totals.activeBots = byBot.size;

  const heaviest = (a: UsageCounts, b: UsageCounts) =>
    b.costUsd - a.costUsd || b.inputTokens + b.outputTokens - (a.inputTokens + a.outputTokens) || b.runs - a.runs;

  return {
    since: since.toISOString(),
    until: now.toISOString(),
    days,
    totals,
    daily: [...daily.values()],
    byBot: [...byBot.values()].sort(heaviest),
    byModel: [...byModel.values()].sort(heaviest),
  };
}
