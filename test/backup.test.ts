import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Crew } from "../src/engine/crew.js";
import { isLimitError } from "../src/engine/limits.js";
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

describe("limit errors", () => {
  it("recognises the ways CLIs say a plan or provider is out of room", () => {
    for (const text of [
      "You've hit your usage limit. It resets at 5pm.",
      "Claude AI usage limit reached|1766300000",
      "429 Too Many Requests",
      "rate_limit_error: Number of request tokens has exceeded your per-minute rate limit",
      "Quota exceeded for quota metric 'Generate Content API requests per minute'",
      "RESOURCE_EXHAUSTED",
      "Overloaded",
      "Your credit balance is too low to access the Anthropic API.",
      "You've hit your session limit",
    ]) {
      expect(isLimitError(text)).toBe(true);
    }
    for (const text of ["mock agent failed on purpose", "SyntaxError: Unexpected token", "permission denied", "", null]) {
      expect(isLimitError(text)).toBe(false);
    }
  });
});

describe("backup model", () => {
  it("answers on the backup when the main engine hits a limit, and says so in the thread", async () => {
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock", backup: { provider: "mock", model: "spare" } });
    expect(scout.backup).toEqual({ provider: "mock", model: "spare" });
    const dm = crew.store.findDm(scout.id)!;
    const [run] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_LIMIT MOCK_REPLY: from the backup").runs);
    expect(run.status).toBe("succeeded");

    const runs = crew.store.listRuns({ threadId: dm.id });
    expect(runs.map((r) => r.status).sort()).toEqual(["failed", "succeeded"]);
    expect(runs.find((r) => r.status === "failed")!.error).toContain("usage limit");

    const messages = crew.store.listMessages(dm.id);
    const note = messages.find((m) => m.role === "system")!;
    expect(note.text).toBe("↪ mock hit a limit, so @scout is answering on its backup, mock (spare).");
    expect(messages.filter((m) => m.role === "bot").map((m) => m.text)).toContain("from the backup");
  });

  it("doesn't retry ordinary failures, bots without a backup, or a backup that also fails", async () => {
    const withBackup = crew.createBot({ handle: "scout", job: "Helps", provider: "mock", backup: { provider: "mock", model: "other" } });
    const plain = crew.createBot({ handle: "plain", job: "Helps", provider: "mock" });

    const dm = crew.store.findDm(withBackup.id)!;
    const [failed] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_FAIL").runs);
    expect(failed.status).toBe("failed");
    expect(crew.store.listRuns({ threadId: dm.id })).toHaveLength(1);

    // The "other" backup model is limited too: one retry, then stop.
    const [both] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_LIMIT").runs);
    expect(both.status).toBe("failed");
    expect(crew.store.listRuns({ threadId: dm.id })).toHaveLength(3);

    const plainDm = crew.store.findDm(plain.id)!;
    const [limited] = await crew.settle(crew.postUserMessage(plainDm.id, "MOCK_LIMIT").runs);
    expect(limited.status).toBe("failed");
    expect(crew.store.listRuns({ threadId: plainDm.id })).toHaveLength(1);
  });

  it("won't replay a turn that already used tools, and explains why", async () => {
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock", backup: { provider: "mock", model: "spare" } });
    const dm = crew.store.findDm(scout.id)!;
    const [run] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_LIMIT_AFTER_TOOL").runs);
    expect(run.status).toBe("failed");
    expect(crew.store.listRuns({ threadId: dm.id })).toHaveLength(1);
    const note = crew.store.listMessages(dm.id).find((m) => m.role === "system")!;
    expect(note.text).toContain("didn't rerun it on the backup");
  });

  it("validates the backup and keeps it different from the main engine", () => {
    expect(() => crew.createBot({ handle: "a", job: "j", provider: "mock", backup: { provider: "gpt" as any } })).toThrow(/backup provider/);
    expect(() => crew.createBot({ handle: "b", job: "j", provider: "mock", model: "x", backup: { provider: "mock", model: "x" } })).toThrow(/differ/);
    const bot = crew.createBot({ handle: "c", job: "j", provider: "mock", backup: { provider: "codex" } });
    expect(bot.backup).toEqual({ provider: "codex", model: null });
    expect(crew.updateBot(bot.id, { backup: null }).backup).toBe(null);
    expect(crew.updateBot(bot.id, { backup: { provider: "claude", model: " sonnet " } }).backup).toEqual({ provider: "claude", model: "sonnet" });
    expect(() => crew.updateBot(bot.id, { provider: "claude", model: "sonnet" })).toThrow(/differ/);
    expect(crew.store.getBot(bot.id)!.backup).toEqual({ provider: "claude", model: "sonnet" });
  });
});
