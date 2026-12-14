const ALIASES: Record<string, string> = {
  hourly: "0 * * * *",
  "@hourly": "0 * * * *",
  daily: "0 9 * * *",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  weekdays: "0 9 * * 1-5",
  weekly: "0 9 * * 1",
  "@weekly": "0 0 * * 0",
  "@monthly": "0 0 1 * *",
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
};

const MONTH_NAMES: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const DOW_NAMES: Record<string, number> = {
  sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6,
};

interface ParsedField {
  wildcard: boolean;
  values: Set<number>;
}

interface ParsedCron {
  normalized: string;
  minute: ParsedField;
  hour: ParsedField;
  dom: ParsedField;
  month: ParsedField;
  dow: ParsedField;
}

function parseAtom(
  raw: string,
  min: number,
  max: number,
  names?: Record<string, number>,
  normalizeValue?: (n: number) => number,
): number {
  const lower = raw.trim().toLowerCase();
  if (names && lower in names) {
    const val = names[lower];
    return normalizeValue ? normalizeValue(val) : val;
  }
  if (!/^\d+$/.test(lower)) {
    throw new Error(`Invalid token "${raw}"`);
  }
  const n = Number.parseInt(lower, 10);
  if (n < min || n > max) {
    throw new Error(`Value ${n} out of range (${min}-${max})`);
  }
  return normalizeValue ? normalizeValue(n) : n;
}

function parseCronField(
  field: string,
  label: string,
  min: number,
  max: number,
  names?: Record<string, number>,
  normalizeValue?: (n: number) => number,
): ParsedField {
  const trimmed = field.trim();
  if (!trimmed) throw new Error(`Missing ${label} field`);

  if (trimmed === "*") {
    const all = new Set<number>();
    for (let v = min; v <= max; v++) {
      all.add(normalizeValue ? normalizeValue(v) : v);
    }
    return { wildcard: true, values: all };
  }

  const values = new Set<number>();
  const parts = trimmed.split(",");
  for (const part of parts) {
    if (!part) throw new Error(`Empty item in ${label} field`);
    const [rangePart, stepPart, extra] = part.split("/");
    if (extra !== undefined) throw new Error(`Invalid "/" syntax in ${label} field`);

    let step = 1;
    if (stepPart !== undefined) {
      if (!/^\d+$/.test(stepPart)) throw new Error(`Invalid step "${stepPart}" in ${label} field`);
      step = Number.parseInt(stepPart, 10);
      if (step < 1) throw new Error(`Step must be >= 1 in ${label} field`);
    }

    if (rangePart === "*") {
      for (let v = min; v <= max; v += step) {
        values.add(normalizeValue ? normalizeValue(v) : v);
      }
      continue;
    }

    if (rangePart.includes("-")) {
      const [startRaw, endRaw, rest] = rangePart.split("-");
      if (!startRaw || !endRaw || rest !== undefined) {
        throw new Error(`Invalid range "${rangePart}" in ${label} field`);
      }
      const start = parseAtom(startRaw, min, max, names);
      const end = parseAtom(endRaw, min, max, names);
      if (start > end) {
        throw new Error(`Range start > end (${start}-${end}) in ${label} field`);
      }
      for (let v = start; v <= end; v += step) {
        values.add(normalizeValue ? normalizeValue(v) : v);
      }
      continue;
    }

    const single = parseAtom(rangePart, min, max, names, normalizeValue);
    if (stepPart !== undefined) {
      for (let v = single; v <= max; v += step) {
        values.add(normalizeValue ? normalizeValue(v) : v);
      }
    } else {
      values.add(single);
    }
  }

  if (values.size === 0) {
    throw new Error(`No matching values in ${label} field`);
  }

  return { wildcard: false, values };
}

export function normalizeCronExpression(raw: string): string {
  const trimmed = raw.trim();
  const alias = ALIASES[trimmed.toLowerCase()];
  return alias ?? trimmed;
}

export function parseCronExpression(raw: string): ParsedCron {
  const normalized = normalizeCronExpression(raw);
  if (!normalized) {
    throw new Error("Enter a 5-field cron expression, e.g. 0 9 * * 1-5");
  }
  const fields = normalized.split(/\s+/);
  if (fields.length !== 5) {
    throw new Error(`Expected 5 fields (minute hour day month weekday), got ${fields.length}`);
  }

  return {
    normalized,
    minute: parseCronField(fields[0], "minute", 0, 59),
    hour: parseCronField(fields[1], "hour", 0, 23),
    dom: parseCronField(fields[2], "day-of-month", 1, 31),
    month: parseCronField(fields[3], "month", 1, 12, MONTH_NAMES),
    dow: parseCronField(fields[4], "weekday", 0, 7, DOW_NAMES, (n) => (n === 7 ? 0 : n)),
  };
}

export function validateCron(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  try {
    const parsed = parseCronExpression(raw);
    const next = getNextCronRuns(parsed.normalized, 1);
    if (next.length === 0) {
      return {
        valid: false,
        normalized: parsed.normalized,
        error: "This schedule never matches a valid calendar date.",
      };
    }
    return { valid: true, normalized: parsed.normalized };
  } catch (err) {
    return {
      valid: false,
      normalized: normalizeCronExpression(raw),
      error: err instanceof Error ? err.message : "Invalid cron expression",
    };
  }
}

function matchesDay(parsed: ParsedCron, date: Date): boolean {
  const domMatch = parsed.dom.values.has(date.getDate());
  const dowMatch = parsed.dow.values.has(date.getDay());
  if (!parsed.dom.wildcard && !parsed.dow.wildcard) {
    return domMatch || dowMatch;
  }
  return domMatch && dowMatch;
}

/**
 * Computes the next `count` matching timestamps using local wall-clock time,
 * jumping across non-matching months/days/hours for fast evaluation.
 */
export function getNextCronRuns(
  raw: string,
  count = 3,
  from: Date = new Date(),
): Date[] {
  let parsed: ParsedCron;
  try {
    parsed = parseCronExpression(raw);
  } catch {
    return [];
  }

  const results: Date[] = [];
  const cursor = new Date(from.getTime());
  cursor.setSeconds(0, 0);
  cursor.setMinutes(cursor.getMinutes() + 1);

  const maxYear = cursor.getFullYear() + 4;
  let guard = 0;

  while (results.length < count && cursor.getFullYear() <= maxYear && guard < 200_000) {
    guard++;

    if (!parsed.month.values.has(cursor.getMonth() + 1)) {
      cursor.setMonth(cursor.getMonth() + 1, 1);
      cursor.setHours(0, 0, 0, 0);
      continue;
    }

    if (!matchesDay(parsed, cursor)) {
      cursor.setDate(cursor.getDate() + 1);
      cursor.setHours(0, 0, 0, 0);
      continue;
    }

    if (!parsed.hour.values.has(cursor.getHours())) {
      cursor.setHours(cursor.getHours() + 1, 0, 0, 0);
      continue;
    }

    if (!parsed.minute.values.has(cursor.getMinutes())) {
      cursor.setMinutes(cursor.getMinutes() + 1, 0, 0);
      continue;
    }

    results.push(new Date(cursor.getTime()));
    cursor.setMinutes(cursor.getMinutes() + 1, 0, 0);
  }

  return results;
}

export function formatCountdown(targetIso: string | null | undefined, nowMs: number): string {
  if (!targetIso) return "—";
  const targetMs = new Date(targetIso).getTime();
  if (Number.isNaN(targetMs)) return "—";
  const diffSec = Math.round((targetMs - nowMs) / 1000);
  if (diffSec <= 0) return "due now";
  if (diffSec < 60) return `in ${diffSec}s`;

  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (mins < 60) {
    return `in ${mins}m ${String(secs).padStart(2, "0")}s`;
  }

  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    return `in ${hours}h ${String(remMins).padStart(2, "0")}m`;
  }

  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `in ${days}d ${remHours}h` : `in ${days}d`;
}

export function formatRunPreviewDate(date: Date): string {
  return date.toLocaleString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
