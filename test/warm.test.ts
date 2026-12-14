import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Crew } from "../src/engine/crew.js";
import { buildClaudeWarmArgs } from "../src/engine/warm-claude.js";
import { buildCodexWarmPolicy } from "../src/engine/warm-codex.js";
import { WarmSessionPool } from "../src/engine/warm-pool.js";
import { claude } from "../src/providers/claude.js";
import { codex } from "../src/providers/codex.js";
import type { RunSpec } from "../src/providers/types.js";
import { tempHome, until } from "./helpers.js";

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const baseSpec: RunSpec = {
  prompt: "hello",
  systemPrompt: "You are Scout.",
  cwd: "/tmp/ws",
  model: "sonnet",
  permission: "workspace",
  sessionId: null,
  extraDirs: ["/tmp/home"],
};

describe("warm permission mapping", () => {
  it("maps Claude Code warm permission levels without widening", () => {
    const ro = buildClaudeWarmArgs({ ...baseSpec, permission: "read-only" });
    expect(ro).toEqual(
      expect.arrayContaining([
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--permission-mode",
        "plan",
        "--permission-prompts",
        "none",
      ]),
    );
    expect(ro).not.toContain("--dangerously-skip-permissions");
    expect(ro).not.toContain("acceptEdits");

    const ws = buildClaudeWarmArgs({ ...baseSpec, permission: "workspace", sessionId: "ses-1" });
    expect(ws).toEqual(
      expect.arrayContaining([
        "--resume",
        "ses-1",
        "--permission-mode",
        "acceptEdits",
        "--permission-prompt-tool",
        "stdio",
        "--add-dir",
        "/tmp/home",
      ]),
    );
    expect(ws).not.toContain("--dangerously-skip-permissions");

    const full = buildClaudeWarmArgs({ ...baseSpec, permission: "full" });
    expect(full).toContain("--dangerously-skip-permissions");
    expect(full).not.toContain("--permission-mode");
  });

  it("maps Codex app-server permission levels without widening", () => {
    const ro = buildCodexWarmPolicy({ ...baseSpec, permission: "read-only" });
    expect(ro.sandbox).toBe("read-only");
    expect(ro.approvalPolicy).toBe("never");
    expect(ro.sandboxPolicy).toEqual({ type: "readOnly", networkAccess: false });

    const ws = buildCodexWarmPolicy({ ...baseSpec, permission: "workspace" });
    expect(ws.sandbox).toBe("workspace-write");
    expect(ws.approvalPolicy).toBe("on-request");
    expect(ws.sandboxPolicy).toEqual({
      type: "workspaceWrite",
      writableRoots: ["/tmp/ws", "/tmp/home"],
      networkAccess: false,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false,
    });

    const full = buildCodexWarmPolicy({ ...baseSpec, permission: "full" });
    expect(full.sandbox).toBe("danger-full-access");
    expect(full.approvalPolicy).toBe("never");
    expect(full.sandboxPolicy).toEqual({ type: "dangerFullAccess" });
  });
});

describe("warm session lifecycle", () => {
  let env: ReturnType<typeof tempHome>;
  let crew: Crew;

  beforeEach(() => {
    env = tempHome();
  });

  afterEach(() => {
    crew?.close();
    env.cleanup();
  });

  it("reuses one warm process across turns and preserves sessionId across restart", async () => {
    crew = new Crew(env.paths, { warm: { idleTimeoutMs: 30_000, maxWarmSessions: 4 } });
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const dm = crew.store.findDm(scout.id)!;
    const key = `${scout.id}:${dm.id}`;

    const [r1] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_REPLY: first").runs);
    expect(r1.status).toBe("succeeded");
    const pid1 = crew.warm.getPid(key);
    expect(pid1).toBeTypeOf("number");
    expect(isPidAlive(pid1!)).toBe(true);

    const [r2] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_REPLY: second").runs);
    expect(r2.status).toBe("succeeded");
    expect(r2.sessionId).toBe(r1.sessionId);
    expect(crew.warm.getPid(key)).toBe(pid1);

    // Close crew (simulating server restart): warm process must exit, saved sessionId must resume.
    crew.close();
    await until(() => !isPidAlive(pid1!), 4000);

    crew = new Crew(env.paths, { warm: { idleTimeoutMs: 30_000, maxWarmSessions: 4 } });
    const [r3] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_REPLY: after-restart").runs);
    expect(r3.status).toBe("succeeded");
    expect(r3.sessionId).toBe(r1.sessionId);
    expect(crew.warm.getPid(key)).not.toBe(pid1);
  });

  it("shuts down idle warm processes after idleTimeoutMs", async () => {
    crew = new Crew(env.paths, { warm: { idleTimeoutMs: 250, maxWarmSessions: 4 } });
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const dm = crew.store.findDm(scout.id)!;
    const key = `${scout.id}:${dm.id}`;

    const [r1] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_REPLY: hello").runs);
    expect(r1.status).toBe("succeeded");
    const pid = crew.warm.getPid(key)!;
    expect(isPidAlive(pid)).toBe(true);

    await until(() => crew.warm.size === 0 && !isPidAlive(pid), 4000);
    expect(crew.warm.has(key)).toBe(false);
  });

  it("enforces maxWarmSessions cap by evicting least-recently-used idle sessions", async () => {
    crew = new Crew(env.paths, { warm: { idleTimeoutMs: 30_000, maxWarmSessions: 2 } });
    const b1 = crew.createBot({ handle: "b1", job: "j", provider: "mock" });
    const b2 = crew.createBot({ handle: "b2", job: "j", provider: "mock" });
    const b3 = crew.createBot({ handle: "b3", job: "j", provider: "mock" });
    const d1 = crew.store.findDm(b1.id)!;
    const d2 = crew.store.findDm(b2.id)!;
    const d3 = crew.store.findDm(b3.id)!;

    await crew.settle(crew.postUserMessage(d1.id, "MOCK_REPLY: 1").runs);
    const pid1 = crew.warm.getPid(`${b1.id}:${d1.id}`)!;
    await crew.settle(crew.postUserMessage(d2.id, "MOCK_REPLY: 2").runs);
    expect(crew.warm.size).toBe(2);

    await crew.settle(crew.postUserMessage(d3.id, "MOCK_REPLY: 3").runs);
    expect(crew.warm.size).toBe(2);
    expect(crew.warm.has(`${b1.id}:${d1.id}`)).toBe(false);
    await until(() => !isPidAlive(pid1), 4000);
  });

  it("falls back automatically to one-process-per-message when the warm process crashes", async () => {
    crew = new Crew(env.paths, { warm: { idleTimeoutMs: 30_000, maxWarmSessions: 4 } });
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const dm = crew.store.findDm(scout.id)!;

    // MOCK_WARM_CRASH exits the warm worker with code 42; the one-shot mock ignores it and replies cleanly.
    const [run] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_WARM_CRASH MOCK_REPLY: recovered").runs);
    expect(run.status).toBe("succeeded");
    const last = crew.store.listMessages(dm.id).at(-1)!;
    expect(last.text).toBe("recovered");
  });

  it("kills the entire process group including spawned children on cancel", async () => {
    crew = new Crew(env.paths, { warm: { idleTimeoutMs: 30_000, maxWarmSessions: 4 } });
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const dm = crew.store.findDm(scout.id)!;
    const key = `${scout.id}:${dm.id}`;

    let childPid: number | null = null;
    crew.bus.on((ev) => {
      if (ev.type === "run.event" && ev.event.type === "tool") {
        const input = ev.event.input as { childPid?: number };
        if (typeof input?.childPid === "number") childPid = input.childPid;
      }
    });

    const { runs } = crew.postUserMessage(dm.id, "MOCK_SPAWN_CHILD");
    const running = await until(() => crew.store.listRuns({ threadId: dm.id }).find((r) => r.status === "running"));
    const spawnedPid = await until(() => childPid ?? undefined, 4000);
    const workerPid = crew.warm.getPid(key)!;
    expect(isPidAlive(spawnedPid)).toBe(true);

    expect(crew.cancelRun(running.id)).toBe(true);
    const [run] = await crew.settle(runs);
    expect(run.status).toBe("cancelled");

    await until(() => !isPidAlive(workerPid) && !isPidAlive(spawnedPid), 4000);
  });
});

describe("claude & codex warm protocol drivers (fake binaries)", () => {
  let env: ReturnType<typeof tempHome>;
  let pool: WarmSessionPool;

  beforeEach(() => {
    env = tempHome();
  });

  afterEach(() => {
    pool?.closeAll();
    env.cleanup();
  });

  it("drives Claude stream-json multi-turn warm session and denies unanswered approvals", async () => {
    const fakeClaude = join(env.paths.home, "fake-claude.cjs");
    writeFileSync(
      fakeClaude,
      `
const readline = require("node:readline");
const out = (v) => process.stdout.write(JSON.stringify(v) + "\\n");
let turn = 0;
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type === "control_request" && m.request?.subtype === "initialize") {
    out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: {} } });
    return;
  }
  if (m.type === "control_response") {
    const behavior = m.response?.response?.behavior || "deny";
    out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "perm:" + behavior } } });
    out({ type: "result", subtype: "success", session_id: "cl-warm-1", result: "perm:" + behavior, usage: { input_tokens: 5, output_tokens: 2 }, total_cost_usd: 0.001 });
    return;
  }
  if (m.type === "user") {
    turn++;
    out({ type: "system", subtype: "init", session_id: "cl-warm-1" });
    if (String(m.message?.content).includes("ASK_PERM")) {
      out({ type: "control_request", request_id: "req-1", request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "echo hi" } } });
      return;
    }
    out({ type: "stream_event", event: { type: "message_start" } });
    out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "turn-" } } });
    out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: String(turn) } } });
    // Also emit full assistant block to verify parser does not duplicate streamed text
    out({ type: "assistant", message: { content: [{ type: "text", text: "turn-" + turn }] } });
    out({ type: "result", subtype: "success", session_id: "cl-warm-1", result: "turn-" + turn, usage: { input_tokens: 10, output_tokens: 3 }, total_cost_usd: 0.002 });
  }
});
`,
    );

    pool = new WarmSessionPool({
      idleTimeoutMs: 30_000,
      binaries: { claude: { cmd: process.execPath, extraArgs: [fakeClaude] } },
    });

    const spec: RunSpec = {
      prompt: "first",
      systemPrompt: "sys",
      cwd: env.paths.home,
      model: null,
      permission: "workspace",
      sessionId: null,
      extraDirs: [],
    };

    const textEvents: string[] = [];
    const r1 = await pool.run("b:t", claude, spec, {
      onEvent: (e) => {
        if (e.type === "text") textEvents.push(e.text);
      },
    }).done;
    expect(r1.ok).toBe(true);
    expect(r1.text).toBe("turn-1");
    expect(r1.sessionId).toBe("cl-warm-1");
    expect(textEvents).toEqual(["turn-", "1"]);

    const pid1 = pool.getPid("b:t");
    const r2 = await pool.run("b:t", claude, { ...spec, prompt: "second", sessionId: r1.sessionId }).done;
    expect(r2.ok).toBe(true);
    expect(r2.text).toBe("turn-2");
    expect(pool.getPid("b:t")).toBe(pid1);

    // Without an onApproval handler, can_use_tool must deny automatically.
    const r3 = await pool.run("b:t", claude, { ...spec, prompt: "ASK_PERM", sessionId: r1.sessionId }).done;
    expect(r3.ok).toBe(true);
    expect(r3.text).toBe("perm:deny");

    // With an onApproval handler returning allow, it allows once.
    const r4 = await pool.run(
      "b:t",
      claude,
      { ...spec, prompt: "ASK_PERM", sessionId: r1.sessionId },
      { onApproval: async () => "allow" },
    ).done;
    expect(r4.ok).toBe(true);
    expect(r4.text).toBe("perm:allow");
  });

  it("drives Codex app-server JSON-RPC multi-turn, steer, and approvals", async () => {
    const fakeCodex = join(env.paths.home, "fake-codex.cjs");
    writeFileSync(
      fakeCodex,
      `
const readline = require("node:readline");
const out = (v) => process.stdout.write(JSON.stringify(v) + "\\n");
let turnSeq = 0;
let pendingApprovalTurn = null;
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const m = JSON.parse(line);
  if (m.method === "initialize") {
    out({ jsonrpc: "2.0", id: m.id, result: { userAgent: "fake-codex" } });
    return;
  }
  if (m.method === "thread/start") {
    out({ jsonrpc: "2.0", id: m.id, result: { thread: { id: "cx-warm-1" } } });
    return;
  }
  if (m.method === "turn/start") {
    turnSeq++;
    const turnId = "turn-" + turnSeq;
    const text = m.params?.input?.[0]?.text || "";
    out({ jsonrpc: "2.0", id: m.id, result: { turn: { id: turnId } } });
    out({ jsonrpc: "2.0", method: "turn/started", params: { threadId: "cx-warm-1", turn: { id: turnId } } });
    if (text.includes("WAIT_STEER")) {
      out({ jsonrpc: "2.0", method: "item/agentMessage/delta", params: { itemId: "m1", delta: "working..." } });
      return;
    }
    if (text.includes("TWO_MESSAGES")) {
      out({ jsonrpc: "2.0", method: "item/agentMessage/delta", params: { itemId: "t1", delta: "Asking first." } });
      out({ jsonrpc: "2.0", method: "item/agentMessage/delta", params: { itemId: "t2", delta: "All " } });
      out({ jsonrpc: "2.0", method: "item/agentMessage/delta", params: { itemId: "t2", delta: "done." } });
      out({ jsonrpc: "2.0", method: "turn/completed", params: { turn: { id: turnId, status: "completed" } } });
      return;
    }
    if (text.includes("ASK_PERM")) {
      pendingApprovalTurn = turnId;
      out({ jsonrpc: "2.0", id: 99, method: "item/commandExecution/requestApproval", params: { command: "echo hi" } });
      return;
    }
    out({ jsonrpc: "2.0", method: "item/agentMessage/delta", params: { itemId: "a" + turnSeq, delta: "codex-" + turnSeq } });
    out({ jsonrpc: "2.0", method: "item/completed", params: { item: { id: "a" + turnSeq, type: "agentMessage", text: "codex-" + turnSeq } } });
    out({ jsonrpc: "2.0", method: "thread/tokenUsage/updated", params: { tokenUsage: { last: { inputTokens: 12, outputTokens: 4 } } } });
    out({ jsonrpc: "2.0", method: "turn/completed", params: { turn: { id: turnId, status: "completed" } } });
    return;
  }
  if (m.method === "turn/steer") {
    const steerText = m.params?.input?.[0]?.text || "";
    out({ jsonrpc: "2.0", id: m.id, result: { turnId: m.params.expectedTurnId } });
    out({ jsonrpc: "2.0", method: "item/agentMessage/delta", params: { itemId: "m1", delta: " -> " + steerText } });
    out({ jsonrpc: "2.0", method: "turn/completed", params: { turn: { id: m.params.expectedTurnId, status: "completed" } } });
    return;
  }
  if (m.id === 99 && m.result) {
    const d = m.result.decision;
    out({ jsonrpc: "2.0", method: "item/agentMessage/delta", params: { itemId: "ap", delta: "decision:" + d } });
    out({ jsonrpc: "2.0", method: "turn/completed", params: { turn: { id: pendingApprovalTurn, status: "completed" } } });
  }
});
`,
    );

    pool = new WarmSessionPool({
      idleTimeoutMs: 30_000,
      binaries: { codex: { cmd: process.execPath, extraArgs: [fakeCodex] } },
    });

    const spec: RunSpec = {
      prompt: "hi",
      systemPrompt: "sys",
      cwd: env.paths.home,
      model: null,
      permission: "workspace",
      sessionId: null,
      extraDirs: [],
    };

    const r1 = await pool.run("b:t", codex, spec).done;
    expect(r1.ok).toBe(true);
    expect(r1.text).toBe("codex-1");
    expect(r1.sessionId).toBe("cx-warm-1");
    expect(r1.usage).toEqual({ inputTokens: 12, outputTokens: 4 });

    const pid = pool.getPid("b:t");
    const r2 = await pool.run("b:t", codex, { ...spec, prompt: "second", sessionId: r1.sessionId }).done;
    expect(r2.ok).toBe(true);
    expect(r2.text).toBe("codex-2");
    expect(pool.getPid("b:t")).toBe(pid);

    // Mid-turn steer
    let sawFirstDelta = false;
    const hSteer = pool.run("b:t", codex, { ...spec, prompt: "WAIT_STEER", sessionId: r1.sessionId }, {
      onEvent: (e) => {
        if (e.type === "text") sawFirstDelta = true;
      },
    });
    expect(hSteer.canSteer).toBe(true);
    await until(() => sawFirstDelta);
    const steered = await hSteer.steer!("redirected");
    expect(steered).toBe(true);
    const r3 = await hSteer.done;
    expect(r3.ok).toBe(true);
    expect(r3.text).toBe("working... -> redirected");

    // Approval deny by default when no handler
    const r4 = await pool.run("b:t", codex, { ...spec, prompt: "ASK_PERM", sessionId: r1.sessionId }).done;
    expect(r4.ok).toBe(true);
    expect(r4.text).toBe("decision:decline");

    const two = await pool.run("b:t", codex, { ...spec, prompt: "TWO_MESSAGES" }).done;
    expect(two.text).toBe("Asking first.\n\nAll done.");
  });
});
