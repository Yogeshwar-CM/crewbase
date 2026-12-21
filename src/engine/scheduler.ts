import { Cron } from "croner";
import type { Routine } from "../core/types.js";
import { NotFound, UserError, type Crew } from "./crew.js";

export interface RoutineInput {
  botId: string;
  threadId?: string | null;
  name: string;
  schedule: string;
  prompt: string;
  enabled?: boolean;
}

export type RoutineView = Routine & { nextRunAt: string | null };

export interface ScheduleEntry {
  routineId: string;
  botId: string;
  name: string;
  at: string;
  /** "upcoming" for a planned run, otherwise the status of a run that happened. */
  status: "upcoming" | "queued" | "running" | "succeeded" | "failed" | "cancelled";
  runId: string | null;
}

const MAX_ENTRIES_PER_ROUTINE = 500;

const ALIASES: Record<string, string> = {
  hourly: "0 * * * *",
  daily: "0 9 * * *",
  weekdays: "0 9 * * 1-5",
  weekly: "0 9 * * 1",
};

export function normalizeSchedule(schedule: string): string {
  const s = schedule.trim();
  return ALIASES[s.toLowerCase()] ?? s;
}

export function validateSchedule(schedule: string): string {
  const pattern = normalizeSchedule(schedule);
  try {
    const job = new Cron(pattern, { paused: true });
    const next = job.nextRun();
    job.stop();
    if (!next) throw new Error("never fires");
  } catch (e) {
    throw new UserError(`Invalid schedule "${schedule}": use cron like "0 9 * * 1-5" or hourly/daily/weekdays/weekly. (${(e as Error).message})`);
  }
  return pattern;
}

export class Scheduler {
  private jobs = new Map<string, Cron>();

  constructor(private crew: Crew) {}

  start(): void {
    for (const r of this.crew.store.listRoutines()) this.arm(r);
  }

  stop(): void {
    for (const job of this.jobs.values()) job.stop();
    this.jobs.clear();
  }

  private arm(routine: Routine): void {
    this.jobs.get(routine.id)?.stop();
    this.jobs.delete(routine.id);
    if (!routine.enabled) return;
    // Return the run's promise so `protect` can skip ticks while the previous run is still going.
    const job = new Cron(routine.schedule, { protect: true, catch: true }, async () => {
      await this.crew.runRoutine(routine.id).catch(() => undefined);
    });
    this.jobs.set(routine.id, job);
  }

  view(routine: Routine): RoutineView {
    const next = this.jobs.get(routine.id)?.nextRun();
    return { ...routine, nextRunAt: next ? next.toISOString() : null };
  }

  /**
   * Past routine runs and planned runs between two instants, for the calendar.
   * Planned runs start from now, so a missed slot never shows as upcoming.
   */
  schedule(from: Date, to: Date, now = new Date()): ScheduleEntry[] {
    if (!(from < to)) throw new UserError("`from` must be before `to`.");
    if (to.getTime() - from.getTime() > 92 * 86_400_000) throw new UserError("Ask for at most 92 days at a time.");
    const routines = this.crew.store.listRoutines();
    const byId = new Map(routines.map((r) => [r.id, r]));
    const entries: ScheduleEntry[] = [];

    const past = this.crew.store.db
      .prepare(
        "select id, routine_id, status, started_at from runs where routine_id is not null and started_at >= ? and started_at < ? order by started_at",
      )
      .all(from.toISOString(), to.toISOString()) as Array<{ id: string; routine_id: string; status: ScheduleEntry["status"]; started_at: string }>;
    for (const run of past) {
      const routine = byId.get(run.routine_id);
      if (!routine) continue;
      entries.push({ routineId: routine.id, botId: routine.botId, name: routine.name, at: run.started_at, status: run.status, runId: run.id });
    }

    const start = from > now ? from : now;
    if (start < to) {
      for (const routine of routines) {
        if (!routine.enabled) continue;
        const job = new Cron(routine.schedule, { paused: true });
        try {
          let cursor: Date | null = job.nextRun(start);
          for (let i = 0; cursor && cursor < to && i < MAX_ENTRIES_PER_ROUTINE; i++) {
            entries.push({ routineId: routine.id, botId: routine.botId, name: routine.name, at: cursor.toISOString(), status: "upcoming", runId: null });
            cursor = job.nextRun(cursor);
          }
        } finally {
          job.stop();
        }
      }
    }
    return entries.sort((a, b) => a.at.localeCompare(b.at));
  }

  list(): RoutineView[] {
    return this.crew.store.listRoutines().map((r) => this.view(r));
  }

  create(input: RoutineInput): RoutineView {
    const bot = this.crew.requireBot(input.botId);
    if (!input.name?.trim()) throw new UserError("Name the routine, e.g. `Morning brief`.");
    if (!input.prompt?.trim()) throw new UserError("Tell the bot what to do on each run.");
    const schedule = validateSchedule(input.schedule ?? "");
    const threadId = input.threadId ? this.crew.requireThread(input.threadId).id : this.crew.store.findDm(bot.id)?.id;
    if (!threadId) throw new NotFound("No thread to post routine results into.");
    const routine = this.crew.store.createRoutine({
      botId: bot.id,
      threadId,
      name: input.name.trim(),
      schedule,
      prompt: input.prompt.trim(),
      enabled: input.enabled ?? true,
    });
    this.arm(routine);
    const view = this.view(routine);
    this.crew.bus.emit({ type: "routine.updated", routine: view });
    return view;
  }

  update(routineId: string, patch: Partial<RoutineInput>): RoutineView {
    const current = this.crew.store.getRoutine(routineId);
    if (!current) throw new NotFound(`No routine ${routineId}`);
    const next: Partial<Routine> = {};
    if (patch.name !== undefined) next.name = patch.name.trim() || current.name;
    if (patch.prompt !== undefined) next.prompt = patch.prompt.trim() || current.prompt;
    if (patch.schedule !== undefined) next.schedule = validateSchedule(patch.schedule);
    if (patch.enabled !== undefined) next.enabled = Boolean(patch.enabled);
    if (patch.botId !== undefined) next.botId = this.crew.requireBot(patch.botId).id;
    if (patch.threadId) next.threadId = this.crew.requireThread(patch.threadId).id;
    const routine = this.crew.store.updateRoutine(routineId, next)!;
    this.arm(routine);
    const view = this.view(routine);
    this.crew.bus.emit({ type: "routine.updated", routine: view });
    return view;
  }

  delete(routineId: string): void {
    this.jobs.get(routineId)?.stop();
    this.jobs.delete(routineId);
    this.crew.store.deleteRoutine(routineId);
  }
}
