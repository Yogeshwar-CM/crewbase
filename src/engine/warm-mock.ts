import type { ChildProcess } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createInterface, type Interface as ReadlineInterface } from "node:readline";
import type { CrewEvent, PermissionLevel } from "../core/types.js";
import { parseJsonLine, type RunSpec } from "../providers/types.js";
import { spawnDetached, terminateProcessTree } from "./process.js";
import { MOCK_SCRIPT_JS } from "../providers/mock-script.js";
import type { RunResult } from "./runner.js";
import {
  WarmTransportError,
  type WarmRunHandle,
  type WarmSession,
  type WarmTurnOptions,
} from "./warm-types.js";

/**
 * Long-lived stdio mock worker used by `crewbase demo`, benchmarks, and deterministic tests.
 * Supports multi-turn reuse, mid-turn steering, approval prompts, child-process spawning (for
 * cancel-kills-children tests), and deliberate warm crashes (for fallback tests).
 */
const WARM_MOCK_SCRIPT = String.raw`
const { spawn } = require("node:child_process");
const readline = require("node:readline");

const session = process.env.CREWBASE_MOCK_SESSION || ("mock-" + Math.random().toString(36).slice(2, 10));
const out = (e) => process.stdout.write(JSON.stringify(e) + "\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let steeredText = null;
let approvalResolvers = new Map();
let running = false;
${MOCK_SCRIPT_JS}

async function handleTurn(prompt) {
  running = true;
  steeredText = null;
  out({ type: "session", session_id: session });

  if (prompt.includes("MOCK_WARM_CRASH")) {
    process.stderr.write("mock warm process crashed\n");
    process.exit(42);
  }
  if (prompt.includes("MOCK_CRASH_AFTER_TOOL")) {
    out({ type: "tool", id: "crash1", name: "shell", input: { command: "git commit" } });
    setTimeout(() => process.exit(42), 50);
    return;
  }
  if (prompt.includes("MOCK_LIMIT") && process.env.CREWBASE_MOCK_MODEL !== "spare") {
    if (prompt.includes("MOCK_LIMIT_AFTER_TOOL")) {
      out({ type: "tool", id: "w1", name: "Write", input: { file_path: "notes.md" } });
      await sleep(10);
    }
    out({ type: "error", message: "You've hit your usage limit. It resets at 5pm." });
    out({ type: "result", text: "", is_error: true, input_tokens: prompt.length, output_tokens: 0 });
    running = false;
    return;
  }
  if (prompt.includes("MOCK_FAIL")) {
    out({ type: "error", message: "mock agent failed on purpose" });
    out({ type: "result", text: "", is_error: true, input_tokens: prompt.length, output_tokens: 0 });
    running = false;
    return;
  }
  if (prompt.includes("MOCK_SPAWN_CHILD")) {
    const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
    out({ type: "tool", id: "spawn1", name: "shell", input: { command: "sleep", childPid: child.pid } });
    await sleep(10000);
  }
  if (prompt.includes("MOCK_APPROVAL")) {
    const reqId = "apr-" + Math.random().toString(36).slice(2, 8);
    const decision = await new Promise((resolve) => {
      approvalResolvers.set(reqId, resolve);
      out({ type: "approval_request", id: reqId, tool: "shell", summary: "Run echo approved", input: { command: "echo approved" } });
    });
    const reply = decision === "allow" ? "approved-ok" : "denied-ok";
    out({ type: "text", text: reply });
    out({ type: "result", text: reply, input_tokens: prompt.length, output_tokens: reply.length });
    running = false;
    return;
  }
  if (prompt.includes("MOCK_SLOW")) {
    for (let i = 0; i < 100; i++) {
      if (steeredText !== null) break;
      await sleep(50);
    }
    if (steeredText !== null) {
      const reply = "steered: " + steeredText;
      out({ type: "text", text: reply });
      out({ type: "result", text: reply, input_tokens: prompt.length, output_tokens: reply.length });
      running = false;
      return;
    }
  }

  const lastRequest = (prompt.split("## Request").pop() || prompt).trim();
  const entry = pickMockEntry(prompt, lastRequest);
  if (entry) {
    await playMockEntry(entry, prompt, {
      out,
      sleep,
      approve: (a) => new Promise((resolve) => {
        const reqId = "apr-" + Math.random().toString(36).slice(2, 8);
        approvalResolvers.set(reqId, resolve);
        out({ type: "approval_request", id: reqId, tool: a.tool || "shell", summary: a.summary || "", input: a.input || {} });
      }),
    });
    running = false;
    return;
  }
  const scripted = lastRequest.match(/MOCK_REPLY:\s*([\s\S]+)$/);
  const handoff = lastRequest.match(/MOCK_HANDOFF:\s*([a-z0-9-]+)/);
  out({ type: "tool", id: "t1", name: "read_memory", input: { file: "MEMORY.md" } });
  await sleep(25);
  out({ type: "tool_result", id: "t1", output: "ok", is_error: false });
  const reply = steeredText !== null
    ? "steered: " + steeredText
    : scripted
      ? scripted[1].trim()
      : handoff
        ? "Plan is ready. @" + handoff[1] + ", over to you."
        : "Got it. Here is my take on: " + lastRequest.split("\n").pop().replace(/@/g, "").slice(0, 200);
  for (const word of reply.split(/(\s+)/)) {
    if (steeredText !== null && !reply.startsWith("steered: ")) break;
    out({ type: "text", text: word });
    await sleep(5);
  }
  out({ type: "result", text: reply, input_tokens: prompt.length, output_tokens: reply.length });
  running = false;
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.type === "turn") {
    void handleTurn(String(msg.prompt || ""));
  } else if (msg.type === "steer" && running) {
    steeredText = String(msg.text || "");
    out({ type: "steer_ack" });
  } else if (msg.type === "approval_response") {
    const fn = approvalResolvers.get(msg.id);
    if (fn) {
      approvalResolvers.delete(msg.id);
      fn(msg.decision === "allow" ? "allow" : "deny");
    }
  }
});
out({ type: "ready", pid: process.pid, session_id: session });
`;

interface ActiveTurn {
  options: WarmTurnOptions;
  permission: PermissionLevel;
  sessionId: string | null;
  text: string;
  error: string | null;
  usage: RunResult["usage"];
  cancelled: boolean;
  timedOut: boolean;
  settled: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  resolve: (result: RunResult) => void;
  reject: (err: Error) => void;
}

export class MockWarmSession implements WarmSession {
  readonly providerId = "mock" as const;
  readonly canSteer = true;
  lastUsedAt = Date.now();

  private child: ChildProcess;
  private lines: ReadlineInterface;
  private _alive = true;
  private activeTurn: ActiveTurn | null = null;
  private sessionId: string | null;
  private readyPromise: Promise<void>;
  private readyResolve!: () => void;
  private readyReject!: (err: Error) => void;
  private readyDone = false;

  constructor(
    readonly key: string,
    readonly configKey: string,
    spec: RunSpec,
    private onDead: () => void,
  ) {
    mkdirSync(spec.cwd, { recursive: true });
    this.sessionId = spec.sessionId;
    const env: Record<string, string> = spec.sessionId ? { CREWBASE_MOCK_SESSION: spec.sessionId } : {};
    if (spec.model) env.CREWBASE_MOCK_MODEL = spec.model;
    const who = spec.systemPrompt?.match(/\(@([a-z0-9_-]+)\)/i)?.[1];
    if (who) env.CREWBASE_MOCK_BOT = who.toLowerCase();

    this.child = spawnDetached(process.execPath, ["-e", WARM_MOCK_SCRIPT], {
      cwd: spec.cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });

    this.readyPromise = new Promise<void>((resolve, reject) => {
      this.readyResolve = () => {
        if (this.readyDone) return;
        this.readyDone = true;
        resolve();
      };
      this.readyReject = (err: Error) => {
        if (this.readyDone) return;
        this.readyDone = true;
        reject(err);
      };
    });
    this.readyPromise.catch(() => undefined);

    this.lines = createInterface({ input: this.child.stdout! });
    this.lines.on("line", (line) => this.handleLine(line));
    this.child.stdin!.on("error", () => undefined);
    this.child.on("error", (err) => this.handleExit(null, err));
    this.child.on("close", (code) => this.handleExit(code));
  }

  get pid(): number | undefined {
    return this.child.pid;
  }

  get alive(): boolean {
    return this._alive;
  }

  get busy(): boolean {
    return this.activeTurn !== null;
  }

  private writeJson(payload: unknown): boolean {
    if (!this._alive || !this.child.stdin || this.child.stdin.destroyed) return false;
    try {
      this.child.stdin.write(JSON.stringify(payload) + "\n");
      return true;
    } catch {
      return false;
    }
  }

  private handleExit(code: number | null, err?: Error): void {
    if (!this._alive) return;
    this._alive = false;
    this.lines.close();
    const message = err ? err.message : `Mock warm session exited with code ${code}`;
    this.readyReject(new WarmTransportError(message));
    const turn = this.activeTurn;
    if (turn && !turn.settled) {
      this.activeTurn = null;
      if (turn.timer) clearTimeout(turn.timer);
      turn.settled = true;
      if (turn.cancelled) {
        const resultText = turn.text.trim();
        turn.options.onEvent?.({ type: "done", text: resultText });
        turn.resolve({
          ok: false,
          cancelled: true,
          text: resultText,
          sessionId: turn.sessionId ?? this.sessionId,
          error: null,
          usage: turn.usage,
        });
      } else {
        turn.reject(new WarmTransportError(message, turn.text.length > 0));
      }
    }
    this.onDead();
  }

  private emitTurnEvent(turn: ActiveTurn, event: CrewEvent): void {
    if (turn.settled) return;
    if (event.type === "session") {
      this.sessionId = event.sessionId;
      turn.sessionId = event.sessionId;
    } else if (event.type === "usage") {
      turn.usage = {
        inputTokens: event.inputTokens ?? turn.usage.inputTokens,
        outputTokens: event.outputTokens ?? turn.usage.outputTokens,
        costUsd: event.costUsd ?? turn.usage.costUsd,
      };
    } else if (event.type === "error") {
      turn.error = event.message;
    }
    turn.options.onEvent?.(event);
  }

  private handleLine(line: string): void {
    const e = parseJsonLine(line);
    if (!e) return;
    if (e.type === "ready") {
      if (e.session_id && !this.sessionId) this.sessionId = e.session_id;
      this.readyResolve();
      return;
    }
    const turn = this.activeTurn;
    if (!turn || turn.settled) return;

    switch (e.type) {
      case "session":
        this.emitTurnEvent(turn, { type: "session", sessionId: e.session_id });
        break;
      case "text":
        turn.text += e.text;
        this.emitTurnEvent(turn, { type: "text", text: e.text, delta: true });
        break;
      case "tool":
        this.emitTurnEvent(turn, { type: "tool", id: e.id, name: e.name, input: e.input });
        break;
      case "tool_result":
        this.emitTurnEvent(turn, { type: "tool_result", id: e.id, output: e.output, isError: Boolean(e.is_error) });
        break;
      case "error":
        this.emitTurnEvent(turn, { type: "error", message: String(e.message ?? "Mock error") });
        break;
      case "approval_request":
        void this.handleApproval(turn, e);
        break;
      case "result": {
        this.emitTurnEvent(turn, {
          type: "usage",
          inputTokens: e.input_tokens,
          outputTokens: e.output_tokens,
          costUsd: 0,
        });
        const resultText = (typeof e.text === "string" ? e.text : turn.text).trim();
        turn.settled = true;
        this.activeTurn = null;
        this.lastUsedAt = Date.now();
        if (turn.timer) clearTimeout(turn.timer);
        const ok = !turn.cancelled && !turn.error && !e.is_error;
        turn.options.onEvent?.({ type: "done", text: resultText });
        turn.resolve({
          ok,
          cancelled: turn.cancelled,
          text: resultText,
          sessionId: turn.sessionId ?? this.sessionId,
          error: turn.error,
          usage: turn.usage,
        });
        break;
      }
    }
  }

  private async handleApproval(turn: ActiveTurn, e: Record<string, any>): Promise<void> {
    let decision: "allow" | "deny" = "deny";
    if (turn.permission === "workspace" && turn.options.onApproval && !turn.settled && !turn.cancelled) {
      try {
        decision = await turn.options.onApproval({
          id: String(e.id),
          tool: String(e.tool ?? "shell"),
          summary: String(e.summary ?? "Approval requested"),
          input: e.input ?? {},
        });
      } catch {
        decision = "deny";
      }
    }
    this.writeJson({ type: "approval_response", id: e.id, decision });
  }

  runTurn(spec: RunSpec, options: WarmTurnOptions): WarmRunHandle {
    if (!this._alive || this.activeTurn) {
      return {
        warm: true,
        canSteer: true,
        cancel() {},
        done: Promise.reject(new WarmTransportError("Mock warm session unavailable")),
      };
    }

    this.lastUsedAt = Date.now();
    let resolveTurn!: (r: RunResult) => void;
    let rejectTurn!: (e: Error) => void;
    const done = new Promise<RunResult>((resolve, reject) => {
      resolveTurn = resolve;
      rejectTurn = reject;
    });

    const turn: ActiveTurn = {
      options,
      permission: spec.permission,
      sessionId: spec.sessionId ?? this.sessionId,
      text: "",
      error: null,
      usage: {},
      cancelled: false,
      timedOut: false,
      settled: false,
      timer: null,
      resolve: resolveTurn,
      reject: rejectTurn,
    };

    if (options.timeoutMs) {
      turn.timer = setTimeout(() => {
        if (turn.settled) return;
        turn.timedOut = true;
        this.close("timeout");
      }, options.timeoutMs);
    }

    this.activeTurn = turn;
    const turnSent = this.readyPromise
      .then(() => {
        if (turn.settled || !this._alive) return false;
        if (!this.writeJson({ type: "turn", prompt: spec.prompt })) {
          this.activeTurn = null;
          turn.settled = true;
          if (turn.timer) clearTimeout(turn.timer);
          turn.reject(new WarmTransportError("Failed to send turn to mock warm session"));
          return false;
        }
        return true;
      })
      .catch((err) => {
        if (!turn.settled) {
          this.activeTurn = null;
          turn.settled = true;
          if (turn.timer) clearTimeout(turn.timer);
          turn.reject(err instanceof Error ? err : new WarmTransportError(String(err)));
        }
        return false;
      });

    return {
      warm: true,
      canSteer: true,
      steer: async (text: string): Promise<boolean> => {
        const ok = await turnSent;
        if (!ok || !this._alive || turn.settled) return false;
        return this.writeJson({ type: "steer", text });
      },
      cancel: () => {
        if (turn.settled) return;
        turn.cancelled = true;
        this.close("cancelled");
      },
      done,
    };
  }

  close(_reason?: string): void {
    const turn = this.activeTurn;
    // Closing under a live turn must end that turn, or its run would wait forever.
    if (turn && !turn.settled && !turn.timedOut) turn.cancelled = true;
    if (this._alive) {
      terminateProcessTree(this.child, 1500);
    }
    if (turn && !turn.settled && (turn.cancelled || turn.timedOut)) {
      this._alive = false;
      this.activeTurn = null;
      if (turn.timer) clearTimeout(turn.timer);
      turn.settled = true;
      this.lines.close();
      const resultText = turn.text.trim();
      turn.options.onEvent?.({ type: "done", text: resultText });
      turn.resolve({
        ok: false,
        cancelled: turn.cancelled,
        text: resultText,
        sessionId: turn.sessionId ?? this.sessionId,
        error: turn.timedOut ? `Run timed out after ${Math.round((turn.options.timeoutMs ?? 0) / 1000)}s` : null,
        usage: turn.usage,
      });
      this.onDead();
    } else if (this._alive) {
      this._alive = false;
      this.lines.close();
      this.onDead();
    }
  }
}
