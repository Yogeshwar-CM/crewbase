import { readFileSync, writeFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Crew } from "../src/engine/crew.js";
import { buildSystemPrompt, extractMentions } from "../src/engine/prompt.js";
import { normalizeSchedule, Scheduler, validateSchedule } from "../src/engine/scheduler.js";
import { parseSkill, parseSlashCommand } from "../src/engine/skills.js";
import { tempHome, until } from "./helpers.js";

let env: ReturnType<typeof tempHome>;
let crew: Crew;

beforeEach(() => {
  env = tempHome();
  crew = new Crew(env.paths, { maxHops: 2 });
});

afterEach(() => {
  crew.close();
  env.cleanup();
});

const bot = (handle: string, job = "Helps out") => crew.createBot({ handle, job, provider: "mock" });

describe("bots", () => {
  it("creates a bot with memory, workspace, DM and starter skills", () => {
    const scout = bot("scout");
    expect(scout.permission).toBe("workspace");
    expect(scout.skills).toEqual(["daily-brief", "research", "review"]);
    expect(crew.store.findDm(scout.id)).toBeDefined();
    expect(readFileSync(crew.memoryPath(scout), "utf8")).toContain("Scout's memory");
  });

  it("rejects bad handles, duplicates and unknown providers", () => {
    bot("scout");
    expect(() => bot("scout")).toThrow(/already exists/);
    expect(() => bot("Bad Handle")).toThrow(/Handle/);
    expect(() => crew.createBot({ handle: "x", job: "j", provider: "gpt" as any })).toThrow(/Provider/);
  });
});

describe("runs", () => {
  it("runs a DM end to end, stores the reply and resumes the session", async () => {
    const scout = bot("scout");
    const dm = crew.store.findDm(scout.id)!;
    const [run] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_REPLY: first").runs);
    expect(run.status).toBe("succeeded");
    expect(run.sessionId).toMatch(/^mock-/);
    const messages = crew.store.listMessages(dm.id);
    expect(messages.map((m) => [m.role, m.text])).toEqual([
      ["user", "MOCK_REPLY: first"],
      ["bot", "first"],
    ]);
    expect(crew.store.listRunEvents(run.id).some((e) => e.type === "tool")).toBe(true);

    const [second] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_REPLY: second").runs);
    expect(second.sessionId).toBe(run.sessionId);
  });

  it("records failures with the CLI's stderr", async () => {
    const scout = bot("scout");
    const dm = crew.store.findDm(scout.id)!;
    const [run] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_FAIL").runs);
    expect(run.status).toBe("failed");
    expect(run.error).toContain("mock agent failed on purpose");
  });

  it("cancels a running run", async () => {
    const scout = bot("scout");
    const dm = crew.store.findDm(scout.id)!;
    const { runs } = crew.postUserMessage(dm.id, "MOCK_SLOW");
    const running = await until(() => crew.store.listRuns({ threadId: dm.id }).find((r) => r.status === "running"));
    await new Promise((r) => setTimeout(r, 200));
    expect(crew.cancelRun(running.id)).toBe(true);
    const [run] = await crew.settle(runs);
    expect(run.status).toBe("cancelled");
  });

  it("leaves another process's active runs alone when a second Crew opens the DB (CLI commands)", async () => {
    const scout = bot("scout");
    const dm = crew.store.findDm(scout.id)!;
    const { runs } = crew.postUserMessage(dm.id, "MOCK_SLOW");
    const running = await until(() => crew.store.listRuns({ threadId: dm.id }).find((r) => r.status === "running"));
    const cli = new Crew(env.paths);
    expect(cli.store.getRun(running.id)!.status).toBe("running");
    cli.close();
    crew.cancelRun(running.id);
    await crew.settle(runs);
  });

  it("routes channel mentions and lets bots hand off to each other with a hop limit", async () => {
    const a = bot("atlas");
    const f = bot("forge");
    const l = bot("lens");
    const channel = crew.createChannel("launch", [a.id, f.id, l.id]);
    await crew.settle(crew.postUserMessage(channel.id, "@atlas MOCK_HANDOFF: forge").runs);
    await until(() => crew.store.listRuns({ threadId: channel.id }).filter((r) => r.status === "succeeded").length === 2);
    await new Promise((r) => setTimeout(r, 300));
    const authors = crew.store
      .listMessages(channel.id)
      .filter((m) => m.role === "bot")
      .map((m) => crew.store.getBot(m.botId!)!.handle);
    expect(authors).toEqual(["atlas", "forge"]);
  });

  it("stops bot ping-pong at the hop limit", async () => {
    const a = bot("atlas");
    const f = bot("forge");
    const channel = crew.createChannel("loop", [a.id, f.id]);
    // Every reply is the same text, so each bot keeps handing back to the other.
    await crew.settle(crew.postUserMessage(channel.id, "@atlas MOCK_REPLY: @forge @atlas again").runs);
    await new Promise((r) => setTimeout(r, 2500));
    // The user's message triggers both bots (2 runs); hand-offs add at most maxHops (2) more.
    const runs = crew.store.listRuns({ threadId: channel.id });
    expect(runs.length).toBeLessThanOrEqual(4);
  });

  it("fails queued runs whose channel was deleted instead of leaving them queued", async () => {
    const a = bot("atlas");
    const channel = crew.createChannel("temp", [a.id]);
    const first = crew.postUserMessage(channel.id, "@atlas MOCK_SLOW").runs;
    const second = crew.postUserMessage(channel.id, "@atlas MOCK_REPLY: later").runs;
    const running = await until(() => crew.store.listRuns({ threadId: channel.id }).find((r) => r.status === "running"));
    crew.store.deleteThread(channel.id);
    crew.cancelRun(running.id);
    await crew.settle(first);
    const [run] = await crew.settle(second);
    expect(run.status).toBe("failed");
    expect(run.error).toMatch(/deleted/);
  });

  it("defaults to the first channel member when nobody is mentioned", async () => {
    const a = bot("atlas");
    const f = bot("forge");
    const channel = crew.createChannel("general", [a.id, f.id]);
    const [run] = await crew.settle(crew.postUserMessage(channel.id, "hello team").runs);
    expect(run.botId).toBe(a.id);
  });

  it("expands /skills into the prompt", async () => {
    const scout = bot("scout");
    const dm = crew.store.findDm(scout.id)!;
    crew.skills.save({ name: "echo", description: "Echo", body: "Reply with MOCK_REPLY: skill-ran" });
    const [run] = await crew.settle(crew.postUserMessage(dm.id, "/echo now").runs);
    expect(run.status).toBe("succeeded");
    const reply = crew.store.listMessages(dm.id).at(-1)!;
    expect(reply.text).toContain("Got it");
  });

  it("injects memory into the system prompt", () => {
    const scout = bot("scout", "Tracks releases");
    writeFileSync(crew.memoryPath(scout), "- User ships on Fridays");
    const dm = crew.store.findDm(scout.id)!;
    const prompt = buildSystemPrompt({
      bot: scout,
      thread: dm,
      crew: [scout],
      memory: readFileSync(crew.memoryPath(scout), "utf8"),
      memoryPath: crew.memoryPath(scout),
      skills: crew.skills.list(),
      transcript: [],
      trigger: { text: "hi", author: "user" },
      resumed: false,
    });
    expect(prompt).toContain("Tracks releases");
    expect(prompt).toContain("User ships on Fridays");
    expect(prompt).toContain("daily-brief");
  });
});

describe("routines", () => {
  it("validates schedules and aliases", () => {
    expect(normalizeSchedule("weekdays")).toBe("0 9 * * 1-5");
    expect(validateSchedule("*/5 * * * *")).toBe("*/5 * * * *");
    expect(() => validateSchedule("every tuesday")).toThrow(/Invalid schedule/);
  });

  it("creates, pauses and runs a routine into the bot's DM", async () => {
    const scheduler = new Scheduler(crew);
    const scout = bot("scout");
    const r = scheduler.create({ botId: scout.id, name: "Ping", schedule: "hourly", prompt: "MOCK_REPLY: pong" });
    expect(r.nextRunAt).not.toBeNull();
    expect(scheduler.update(r.id, { enabled: false }).nextRunAt).toBeNull();
    const run = await crew.runRoutine(r.id);
    expect(run.status).toBe("succeeded");
    const dm = crew.store.findDm(scout.id)!;
    const texts = crew.store.listMessages(dm.id).map((m) => m.text);
    expect(texts[0]).toContain("Routine “Ping”");
    expect(texts.at(-1)).toBe("pong");
    scheduler.stop();
  });
});

describe("routine overlap", () => {
  it("skips a tick while the previous run of the routine is still going", async () => {
    const scheduler = new Scheduler(crew);
    const scout = bot("scout");
    scheduler.create({ botId: scout.id, name: "Busy", schedule: "* * * * * *", prompt: "MOCK_SLOW" });
    await new Promise((r) => setTimeout(r, 3200));
    scheduler.stop();
    const runs = crew.store.listRuns({ botId: scout.id });
    expect(runs.length).toBe(1);
  });
});

describe("parsing helpers", () => {
  it("extracts mentions of crew members only", () => {
    const a = bot("atlas");
    const f = bot("forge");
    expect(extractMentions("hey @Forge and @nobody, email a@b.com", [a, f]).map((b) => b.handle)).toEqual(["forge"]);
  });

  it("parses SKILL.md frontmatter and slash commands", () => {
    const skill = parseSkill("x", "---\nname: triage\ndescription: Sort issues\n---\n\nDo it.");
    expect(skill).toEqual({ name: "triage", description: "Sort issues", body: "Do it." });
    expect(parseSlashCommand("/triage the backlog")).toEqual({ name: "triage", args: "the backlog" });
    expect(parseSlashCommand("not /a command")).toBeNull();
  });
});
