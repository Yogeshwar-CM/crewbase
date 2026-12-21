import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Crew } from "../src/engine/crew.js";
import { Scheduler } from "../src/engine/scheduler.js";
import { tempHome } from "./helpers.js";

let env: ReturnType<typeof tempHome>;
let crew: Crew;
let scheduler: Scheduler;

beforeEach(() => {
  env = tempHome();
  crew = new Crew(env.paths);
  scheduler = new Scheduler(crew);
});

afterEach(() => {
  scheduler.stop();
  crew.close();
  env.cleanup();
});

describe("schedule calendar", () => {
  it("lists past routine runs and upcoming slots, never a missed slot as upcoming", () => {
    const scout = crew.createBot({ handle: "scout", job: "Watches", provider: "mock" });
    const daily = scheduler.create({ botId: scout.id, name: "Brief", schedule: "0 9 * * *", prompt: "brief" });
    const paused = scheduler.create({ botId: scout.id, name: "Paused", schedule: "hourly", prompt: "x", enabled: false });
    const run = crew.store.createRun({ botId: scout.id, threadId: daily.threadId, routineId: daily.id });
    crew.store.db.prepare("update runs set started_at = ?, status = 'succeeded' where id = ?").run("2026-12-20T09:00:00.000Z", run.id);

    const now = new Date("2026-12-21T12:00:00Z");
    const entries = scheduler.schedule(new Date("2026-12-19T00:00:00Z"), new Date("2026-12-24T00:00:00Z"), now);
    expect(entries.filter((e) => e.status === "succeeded").map((e) => e.runId)).toEqual([run.id]);
    const upcoming = entries.filter((e) => e.status === "upcoming");
    expect(upcoming.length).toBeGreaterThan(1);
    expect(upcoming.every((e) => new Date(e.at) >= now && e.routineId === daily.id)).toBe(true);
    expect(entries.some((e) => e.routineId === paused.id)).toBe(false);
    expect(entries.map((e) => e.at)).toEqual([...entries.map((e) => e.at)].sort());
  });

  it("refuses backwards or very long ranges", () => {
    expect(() => scheduler.schedule(new Date("2026-12-02"), new Date("2026-12-01"))).toThrow(/before/);
    expect(() => scheduler.schedule(new Date("2026-01-01"), new Date("2026-12-01"))).toThrow(/92 days/);
  });
});
