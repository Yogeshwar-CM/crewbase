import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Crew } from "../src/engine/crew.js";
import { tempHome, until } from "./helpers.js";

describe("warm session safety", () => {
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

  const running = (threadId: string) =>
    until(() => crew.store.listRuns({ threadId }).find((r) => r.status === "running"));

  it("never replays a message whose warm process crashed after it started using tools", async () => {
    const bot = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const dm = crew.store.findDm(bot.id)!;
    const [run] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_CRASH_AFTER_TOOL").runs);
    expect(run.status).toBe("failed");
    expect(run.error).toMatch(/not repeated/i);
    expect(crew.store.listRunEvents(run.id).filter((e) => e.type === "tool")).toHaveLength(1);

    const [next] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_REPLY: recovered").runs);
    expect(next.status).toBe("succeeded");
  });

  it("lets a running turn finish when the bot's settings change, then uses the new settings", async () => {
    const bot = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const dm = crew.store.findDm(bot.id)!;
    const key = `${bot.id}:${dm.id}`;
    const first = crew.postUserMessage(dm.id, "MOCK_SLOW").runs;
    const active = await running(dm.id);
    const pid = crew.warm.getPid(key);

    crew.updateBot(bot.id, { permission: "read-only" });
    expect((await crew.steerRun(active.id, "wrap up")).steered).toBe(true);
    const [r1] = await crew.settle(first);
    expect(r1.status).toBe("succeeded");

    const [r2] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_REPLY: after").runs);
    expect(r2.status).toBe("succeeded");
    expect(crew.warm.getPid(key)).not.toBe(pid);
  });

  it("ends a running turn, instead of hanging, when its thread is reset", async () => {
    const bot = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const dm = crew.store.findDm(bot.id)!;
    const first = crew.postUserMessage(dm.id, "MOCK_SLOW").runs;
    await running(dm.id);
    crew.resetThread(dm.id);
    const [r1] = await crew.settle(first);
    expect(r1.status).toBe("cancelled");
    const [r2] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_REPLY: fresh").runs);
    expect(r2.status).toBe("succeeded");
  });

  it("keeps working after a thread or bot is deleted while it is running", async () => {
    const bot = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const extra = crew.createSession(bot.id, "extra");
    const first = crew.postUserMessage(extra.id, "MOCK_SLOW").runs;
    await running(extra.id);
    crew.deleteThread(extra.id);
    await crew.settle(first);

    const dm = crew.store.findDm(bot.id)!;
    const second = crew.postUserMessage(dm.id, "MOCK_SLOW").runs;
    await running(dm.id);
    crew.deleteBot(bot.id);
    await crew.settle(second);

    const other = crew.createBot({ handle: "forge", job: "Helps", provider: "mock" });
    const [r] = await crew.settle(crew.postUserMessage(crew.store.findDm(other.id)!.id, "MOCK_REPLY: ok").runs);
    expect(r.status).toBe("succeeded");
  });

  it("refuses to run in the main workspace when a thread's isolated worktree is gone", async () => {
    const repo = join(env.paths.home, "repo");
    mkdirSync(repo, { recursive: true });
    const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "ignore" });
    git("init");
    writeFileSync(join(repo, "a.txt"), "a");
    git("add", ".");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-m", "init");
    const bot = crew.createBot({ handle: "scout", job: "Helps", provider: "mock", workspace: repo });
    const thread = crew.createSession(bot.id, "isolated", { worktree: true });
    rmSync(thread.worktreePath!, { recursive: true, force: true });

    const [run] = await crew.settle(crew.postUserMessage(thread.id, "MOCK_REPLY: should not run").runs);
    expect(run.status).toBe("failed");
    expect(run.error).toMatch(/isolated copy/i);
  });
});
