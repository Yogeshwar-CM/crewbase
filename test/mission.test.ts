import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Crew } from "../src/engine/crew.js";
import { kindOf, listLibrary, mimeOf, resolveLibraryFile } from "../src/engine/library.js";
import { localDay, usageSummary } from "../src/engine/usage.js";
import { tempHome } from "./helpers.js";

let env: ReturnType<typeof tempHome>;
let crew: Crew;

beforeEach(() => {
  env = tempHome();
  crew = new Crew(env.paths);
});

afterEach(() => {
  crew.close();
  env.cleanup();
});

/** Inserts a finished run directly, so tests control dates and numbers. */
function seedRun(botId: string, startedAt: string, patch: { input?: number; output?: number; cost?: number | null; status?: string; provider?: string; model?: string | null; routine?: string } = {}) {
  const thread = crew.store.findDm(botId)!;
  const run = crew.store.createRun({ botId, threadId: thread.id, routineId: patch.routine ?? null });
  crew.store.db
    .prepare("update runs set started_at = ?, status = ?, input_tokens = ?, output_tokens = ?, cost_usd = ? where id = ?")
    .run(startedAt, patch.status ?? "succeeded", patch.input ?? 0, patch.output ?? 0, patch.cost === undefined ? null : patch.cost, run.id);
  if (patch.provider) crew.store.setRunEngine(run.id, patch.provider, patch.model ?? null);
  return run;
}

describe("usage", () => {
  it("sums runs per day, bot and model in the viewer's time zone", () => {
    const scout = crew.createBot({ handle: "scout", job: "Watches", provider: "mock" });
    const forge = crew.createBot({ handle: "forge", job: "Builds", provider: "mock" });
    const now = new Date("2026-12-21T12:00:00Z");
    // 20 Dec 20:00 UTC is 21 Dec 01:30 in IST.
    seedRun(scout.id, "2026-12-20T20:00:00Z", { input: 100, output: 50, cost: 0.5, provider: "claude", model: "opus" });
    seedRun(scout.id, "2026-12-19T08:00:00Z", { input: 10, output: 5, cost: null, provider: "claude", model: "opus", status: "failed" });
    seedRun(forge.id, "2026-12-21T09:00:00Z", { input: 1000, output: 400, cost: 2, provider: "codex", model: null, routine: "r1" });
    seedRun(forge.id, "2026-10-01T09:00:00Z", { input: 9999, cost: 99 }); // outside the window

    const ist = usageSummary(crew.store, { days: 7, offsetMinutes: 330, now });
    expect(ist.daily).toHaveLength(7);
    expect(ist.daily.at(-1)!.date).toBe("2026-12-21");
    expect(ist.daily.at(-1)!.runs).toBe(2);
    expect(ist.daily.find((d) => d.date === "2026-12-19")!.failed).toBe(1);
    expect(ist.totals.runs).toBe(3);
    expect(ist.totals.costUsd).toBe(2.5);
    expect(ist.totals.costedRuns).toBe(2);
    expect(ist.totals.routineRuns).toBe(1);
    expect(ist.totals.activeBots).toBe(2);
    expect(ist.byBot.map((b) => b.handle)).toEqual(["forge", "scout"]);
    expect(ist.byModel.map((m) => [m.provider, m.model, m.runs])).toEqual([
      ["codex", null, 1],
      ["claude", "opus", 2],
    ]);

    const utc = usageSummary(crew.store, { days: 7, offsetMinutes: 0, now });
    expect(utc.daily.find((d) => d.date === "2026-12-20")!.runs).toBe(1);
  });

  it("falls back to the bot's provider for runs recorded before this change", () => {
    const scout = crew.createBot({ handle: "scout", job: "Watches", provider: "mock" });
    seedRun(scout.id, new Date().toISOString(), { input: 5 });
    const summary = usageSummary(crew.store, { days: 1 });
    expect(summary.byModel[0].provider).toBe("mock");
  });

  it("records the engine on real runs", async () => {
    const scout = crew.createBot({ handle: "scout", job: "Watches", provider: "mock", model: "tiny" });
    const dm = crew.store.findDm(scout.id)!;
    await crew.settle(crew.postUserMessage(dm.id, "MOCK_REPLY: hi").runs);
    const summary = usageSummary(crew.store, { days: 1 });
    expect(summary.byModel).toHaveLength(1);
    expect(summary.byModel[0].model).toBe("tiny");
    expect(summary.totals.messages).toBe(1);
  });

  it("computes local days across the date line", () => {
    expect(localDay(new Date("2026-12-31T20:00:00Z"), 330)).toBe("2027-01-01");
    expect(localDay(new Date("2026-01-01T03:00:00Z"), -300)).toBe("2025-12-31");
  });
});

describe("library", () => {
  it("lists workspace files newest first with kinds, counts and the run that made them", () => {
    const scout = crew.createBot({ handle: "scout", job: "Watches", provider: "mock" });
    const ws = scout.workspace;
    mkdirSync(join(ws, "reports"), { recursive: true });
    mkdirSync(join(ws, "node_modules", "x"), { recursive: true });
    writeFileSync(join(ws, "reports", "weekly.md"), "# hi");
    writeFileSync(join(ws, "chart.png"), "png");
    writeFileSync(join(ws, "data.csv"), "a,b");
    writeFileSync(join(ws, "node_modules", "x", "index.js"), "skip me");
    writeFileSync(join(ws, ".secret"), "skip me too");

    const run = seedRun(scout.id, new Date().toISOString());
    crew.store.appendRunEvent(run.id, 0, { type: "tool", id: "t1", name: "Write", input: { file_path: join(ws, "reports", "weekly.md") } });
    crew.store.appendRunEvent(run.id, 1, { type: "tool", id: "t2", name: "Write", input: { path: "chart.png" } });

    const all = listLibrary(crew.store);
    expect(all.items.map((i) => i.path).sort()).toEqual(["chart.png", "data.csv", "reports/weekly.md"]);
    expect(all.counts.kinds.image).toBe(1);
    expect(all.counts.kinds.document).toBe(1);
    expect(all.counts.kinds.spreadsheet).toBe(1);
    expect(all.counts.bots[scout.id]).toBe(3);
    const weekly = all.items.find((i) => i.path === "reports/weekly.md")!;
    expect(weekly.source?.runId).toBe(run.id);
    expect(all.items.find((i) => i.path === "chart.png")!.source?.runId).toBe(run.id);
    expect(all.items.find((i) => i.path === "data.csv")!.source).toBe(null);

    expect(listLibrary(crew.store, { kind: "image" }).items.map((i) => i.name)).toEqual(["chart.png"]);
    const searched = listLibrary(crew.store, { q: "WEEK" });
    expect(searched.items).toHaveLength(1);
    expect(searched.counts.total).toBe(1);
  });

  it("never serves a path outside the workspace", () => {
    const scout = crew.createBot({ handle: "scout", job: "Watches", provider: "mock" });
    writeFileSync(join(scout.workspace, "ok.txt"), "fine");
    writeFileSync(join(env.paths.home, "outside.txt"), "private");
    symlinkSync(join(env.paths.home, "outside.txt"), join(scout.workspace, "link.txt"));
    expect(resolveLibraryFile(scout, "ok.txt")).toMatch(/ok\.txt$/);
    expect(resolveLibraryFile(scout, "../../outside.txt")).toBe(null);
    expect(resolveLibraryFile(scout, "link.txt")).toBe(null);
    expect(resolveLibraryFile(scout, "")).toBe(null);
    expect(resolveLibraryFile(scout, "missing.txt")).toBe(null);
  });

  it("classifies files and never serves markup as something a browser would run", () => {
    expect(kindOf("a.TSX")).toBe("code");
    expect(kindOf("deck.pptx")).toBe("document");
    expect(kindOf("clip.mov")).toBe("media");
    expect(kindOf("archive.zip")).toBe("other");
    expect(mimeOf("x.png")).toBe("image/png");
    expect(mimeOf("x.svg")).toBe("application/octet-stream");
    expect(mimeOf("x.html")).toBe("application/octet-stream");
  });
});

describe("usage with a backup engine", () => {
  it("counts a backup run under the model that answered", async () => {
    const { usageSummary } = await import("../src/engine/usage.js");
    const scout = crew.createBot({ handle: "scout2", job: "Helps", provider: "mock", backup: { provider: "mock", model: "spare" } });
    const dm = crew.store.findDm(scout.id)!;
    await crew.settle(crew.postUserMessage(dm.id, "MOCK_LIMIT MOCK_REPLY: from the backup").runs);
    const models = usageSummary(crew.store).byModel.map((m) => `${m.provider}:${m.model ?? ""}:${m.runs}`).sort();
    expect(models).toEqual(["mock::1", "mock:spare:1"]);
  });
});
