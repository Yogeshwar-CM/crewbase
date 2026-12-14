import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Crew } from "../src/engine/crew.js";
import { tempHome, until } from "./helpers.js";

describe("run controls: queue, steer, and approvals", () => {
  let env: ReturnType<typeof tempHome>;
  let crew: Crew;

  beforeEach(() => {
    env = tempHome();
  });

  afterEach(() => {
    crew?.close();
    env.cleanup();
  });

  it("queues a follow-up behind an active run and lets a queued run be cancelled independently", async () => {
    crew = new Crew(env.paths);
    const bot = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const dm = crew.store.findDm(bot.id)!;

    const first = crew.postUserMessage(dm.id, "MOCK_SLOW").runs;
    const running = await until(() => crew.store.listRuns({ threadId: dm.id }).find((r) => r.status === "running"));

    const second = crew.postUserMessage(dm.id, "MOCK_REPLY: queued-cancelled").runs;
    const third = crew.postUserMessage(dm.id, "MOCK_REPLY: queued-kept").runs;

    const queuedRuns = await until(() => {
      const q = crew.store.listRuns({ threadId: dm.id }).filter((r) => r.status === "queued");
      return q.length === 2 ? q : undefined;
    });
    // Cancel only the first queued run (oldest queued = second message).
    const oldestQueued = queuedRuns.sort((a, b) => a.startedAt.localeCompare(b.startedAt))[0];
    expect(crew.cancelRun(oldestQueued.id)).toBe(true);

    // Steer the slow run so it finishes quickly, then third queued run executes on the warm process.
    expect((await crew.steerRun(running.id, "wrap up")).steered).toBe(true);

    const [r1] = await crew.settle(first);
    const [r2] = await crew.settle(second);
    const [r3] = await crew.settle(third);
    expect(r1.status).toBe("succeeded");
    expect(r2.status).toBe("cancelled");
    expect(r3.status).toBe("succeeded");
    expect(crew.store.listMessages(dm.id).at(-1)!.text).toBe("queued-kept");
  });

  it("steers an active warm run mid-turn and records the steering message", async () => {
    crew = new Crew(env.paths);
    const bot = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const dm = crew.store.findDm(bot.id)!;

    const { runs } = crew.postUserMessage(dm.id, "MOCK_SLOW");
    const running = await until(() =>
      crew.store.listRuns({ threadId: dm.id }).find((r) => r.status === "running" && crew.canSteerRun(r.id)),
    );

    const res = await crew.steerRun(running.id, "focus on tests");
    expect(res.steered).toBe(true);
    expect(res.message?.text).toBe("focus on tests");

    const [done] = await crew.settle(runs);
    expect(done.status).toBe("succeeded");
    expect(crew.store.listRunEvents(done.id)).toContainEqual({ type: "steered", text: "focus on tests" });
    const botReply = crew.store.listMessages(dm.id).find((m) => m.runId === done.id);
    expect(botReply?.text).toBe("steered: focus on tests");
  });

  it("handles Allow once and Deny approval prompts in workspace mode", async () => {
    crew = new Crew(env.paths, { approvalTimeoutMs: 5000 });
    const bot = crew.createBot({ handle: "scout", job: "Helps", provider: "mock", permission: "workspace" });
    const dm = crew.store.findDm(bot.id)!;

    // 1) Allow once
    const run1 = crew.postUserMessage(dm.id, "MOCK_APPROVAL").runs;
    const req1 = await until(() => crew.listApprovals(dm.id)[0]);
    expect(req1.status).toBe("pending");
    expect(req1.tool).toBe("shell");
    const resolved1 = crew.resolveApproval(req1.id, "allow");
    expect(resolved1.status).toBe("allowed");
    const [done1] = await crew.settle(run1);
    expect(done1.status).toBe("succeeded");
    expect(crew.store.listMessages(dm.id).find((m) => m.runId === done1.id)?.text).toBe("approved-ok");

    // 2) Deny
    const run2 = crew.postUserMessage(dm.id, "MOCK_APPROVAL").runs;
    const req2 = await until(() => crew.listApprovals(dm.id)[0]);
    const resolved2 = crew.resolveApproval(req2.id, "deny");
    expect(resolved2.status).toBe("denied");
    const [done2] = await crew.settle(run2);
    expect(done2.status).toBe("succeeded");
    expect(crew.store.listMessages(dm.id).find((m) => m.runId === done2.id)?.text).toBe("denied-ok");
  });

  it("denies unanswered approvals automatically on timeout and denies read-only approvals immediately", async () => {
    crew = new Crew(env.paths, { approvalTimeoutMs: 180 });
    const wsBot = crew.createBot({ handle: "wsbot", job: "Helps", provider: "mock", permission: "workspace" });
    const wsDm = crew.store.findDm(wsBot.id)!;

    const statuses: string[] = [];
    crew.bus.on((ev) => {
      if (ev.type === "approval.updated") statuses.push(ev.approval.status);
    });

    const [timedOutRun] = await crew.settle(crew.postUserMessage(wsDm.id, "MOCK_APPROVAL").runs);
    expect(timedOutRun.status).toBe("succeeded");
    expect(statuses).toContain("expired");
    expect(crew.store.listMessages(wsDm.id).find((m) => m.runId === timedOutRun.id)?.text).toBe("denied-ok");

    // Read-only bot must never open an interactive approval prompt; always denies.
    const roBot = crew.createBot({ handle: "robot", job: "Reads", provider: "mock", permission: "read-only" });
    const roDm = crew.store.findDm(roBot.id)!;
    const beforeCount = statuses.length;
    const [roRun] = await crew.settle(crew.postUserMessage(roDm.id, "MOCK_APPROVAL").runs);
    expect(roRun.status).toBe("succeeded");
    expect(statuses.length).toBe(beforeCount);
    expect(crew.store.listMessages(roDm.id).find((m) => m.runId === roRun.id)?.text).toBe("denied-ok");
  });
});
