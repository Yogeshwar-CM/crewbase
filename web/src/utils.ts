import type { CrewEvent, ProviderId } from "./types";

export const EMOJI_CHOICES = [
  "🤖", "🧭", "🔨", "🔭", "🦉", "🦊",
  "⚡", "🧠", "🧪", "🛡️", "🚀", "📚",
  "🎨", "🔍", "📊", "🛠️", "📝", "🎯",
  "🌐", "🐙", "🦾", "✨", "🔥", "💡",
] as const;

export const PROVIDER_META: Record<
  ProviderId,
  { short: string; badgeClass: string }
> = {
  claude: {
    short: "Claude",
    badgeClass: "bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/25",
  },
  codex: {
    short: "Codex",
    badgeClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
  },
  gemini: {
    short: "Gemini",
    badgeClass: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25",
  },
  opencode: {
    short: "opencode",
    badgeClass: "bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/25",
  },
  mock: {
    short: "Mock",
    badgeClass: "bg-zinc-500/15 text-zinc-600 dark:text-zinc-300 border-zinc-500/25",
  },
};

export function formatClockTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function formatRelativeTime(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return "Never";
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return "—";
  const diffSec = Math.round((target - nowMs) / 1000);
  const abs = Math.abs(diffSec);
  const future = diffSec > 0;

  if (abs < 45) return future ? "in <1m" : "just now";
  const mins = Math.round(abs / 60);
  if (mins < 60) return future ? `in ${mins}m` : `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    const label = remMins > 0 && hours < 6 ? `${hours}h ${remMins}m` : `${hours}h`;
    return future ? `in ${label}` : `${label} ago`;
  }
  const days = Math.round(hours / 24);
  if (days < 30) return future ? `in ${days}d` : `${days}d ago`;
  return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });
}

export function formatDuration(startedAt: string, endedAt: string | null): string {
  const start = new Date(startedAt).getTime();
  const end = endedAt ? new Date(endedAt).getTime() : Date.now();
  if (Number.isNaN(start) || Number.isNaN(end)) return "—";
  const ms = Math.max(0, end - start);
  if (ms < 1000) return `${ms}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${mins}m ${rem}s`;
}

export function formatTokens(n: number | null): string {
  if (n == null) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function formatCost(costUsd: number | null): string {
  if (costUsd == null) return "—";
  if (costUsd === 0) return "$0.00";
  if (costUsd < 0.01) return `$${costUsd.toFixed(4)}`;
  return `$${costUsd.toFixed(2)}`;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function humanizeCron(schedule: string): string {
  const s = schedule.trim().toLowerCase();
  if (s === "hourly" || s === "0 * * * *") return "Every hour";
  if (s === "daily" || s === "0 9 * * *") return "Daily at 09:00";
  if (s === "weekdays" || s === "0 9 * * 1-5") return "Weekdays at 09:00";
  if (s === "weekly" || s === "0 9 * * 1") return "Mondays at 09:00";

  const parts = schedule.trim().split(/\s+/);
  if (parts.length !== 5) return "Custom schedule";
  const [min, hour, dom, mon, dow] = parts;

  if (min.startsWith("*/") && hour === "*" && dom === "*" && mon === "*" && dow === "*") {
    return `Every ${min.slice(2)} min`;
  }
  if (/^\d+$/.test(min) && hour.startsWith("*/") && dom === "*" && mon === "*" && dow === "*") {
    return `Every ${hour.slice(2)} hours at :${pad2(Number(min))}`;
  }
  if (/^\d+$/.test(min) && hour === "*" && dom === "*" && mon === "*" && dow === "*") {
    return `Hourly at :${pad2(Number(min))}`;
  }
  if (/^\d+$/.test(min) && /^\d+$/.test(hour) && dom === "*" && mon === "*") {
    const time = `${pad2(Number(hour))}:${pad2(Number(min))}`;
    if (dow === "*") return `Daily at ${time}`;
    if (dow === "1-5") return `Weekdays at ${time}`;
    if (dow === "0,6" || dow === "6,0") return `Weekends at ${time}`;
    if (/^[0-6]$/.test(dow)) return `${WEEKDAYS[Number(dow)]}s at ${time}`;
  }
  return "Custom cron";
}

export interface ToolCallItem {
  id: string;
  name: string;
  input: unknown;
  inputSummary: string;
  status: "running" | "ok" | "error";
  output?: string;
}

export function summarizeToolInput(input: unknown): string {
  if (input == null) return "";
  if (typeof input === "string") return truncate(input.replace(/\s+/g, " ").trim(), 72);
  if (typeof input === "object" && !Array.isArray(input)) {
    const obj = input as Record<string, unknown>;
    const preferredKeys = [
      "command",
      "cmd",
      "file",
      "path",
      "file_path",
      "query",
      "url",
      "pattern",
      "prompt",
      "name",
    ];
    for (const k of preferredKeys) {
      if (typeof obj[k] === "string" && obj[k].trim()) {
        return truncate(obj[k].replace(/\s+/g, " ").trim(), 72);
      }
    }
    const entries = Object.entries(obj)
      .filter(([, v]) => v !== undefined && v !== null)
      .slice(0, 2)
      .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`);
    return truncate(entries.join(" "), 72);
  }
  try {
    return truncate(JSON.stringify(input), 72);
  } catch {
    return "";
  }
}

export function truncate(str: string, max: number): string {
  if (str.length <= max) return str;
  return `${str.slice(0, max - 1)}…`;
}

export function extractToolCalls(events: CrewEvent[] | undefined, runFinished: boolean): ToolCallItem[] {
  if (!events || events.length === 0) return [];
  const list: ToolCallItem[] = [];
  const byId = new Map<string, ToolCallItem>();

  for (const ev of events) {
    if (ev.type === "tool") {
      const item: ToolCallItem = {
        id: ev.id,
        name: ev.name,
        input: ev.input,
        inputSummary: summarizeToolInput(ev.input),
        status: runFinished ? "ok" : "running",
      };
      list.push(item);
      byId.set(ev.id, item);
    } else if (ev.type === "tool_result") {
      const target = byId.get(ev.id) ?? list[list.length - 1];
      if (target) {
        target.status = ev.isError ? "error" : "ok";
        target.output = ev.output;
      }
    }
  }
  return list;
}

export function sanitizeHandle(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 32);
}

/** Links from Markdown, GitHub or agents: only web and mail links, never `javascript:` and friends. */
export function isSafeHref(raw: string): boolean {
  const trimmed = raw.trim().toLowerCase();
  return (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("mailto:")
  );
}

const VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

/** Semver-ish compare: <0 if a<b, 0 if equal or unparseable, >0 if a>b. */
export function compareVersions(a: string, b: string): number {
  const ma = VERSION_RE.exec(a.trim());
  const mb = VERSION_RE.exec(b.trim());
  if (!ma || !mb) return 0;
  for (let i = 1; i <= 3; i++) {
    const d = Number(ma[i]) - Number(mb[i]);
    if (d !== 0) return d;
  }
  if (ma[4] === mb[4]) return 0;
  if (!ma[4]) return 1;
  if (!mb[4]) return -1;
  return ma[4] < mb[4] ? -1 : 1;
}

