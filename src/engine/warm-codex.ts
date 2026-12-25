import type { ChildProcess } from "node:child_process";
import { VERSION } from "../core/version.js";
import { mkdirSync } from "node:fs";
import { createInterface, type Interface as ReadlineInterface } from "node:readline";
import type { CrewEvent, PermissionLevel } from "../core/types.js";
import { parseJsonLine, stringify, type RunSpec } from "../providers/types.js";
import { agentNote, describeOperation } from "./approval.js";
import { spawnDetached, terminateProcessTree } from "./process.js";
import type { RunResult } from "./runner.js";
import {
  WarmTransportError,
  type WarmRunHandle,
  type WarmSession,
  type WarmTurnOptions,
} from "./warm-types.js";

export interface CodexWarmPolicy {
  sandbox: "read-only" | "workspace-write" | "danger-full-access";
  approvalPolicy: "never" | "on-request";
  sandboxPolicy:
    | { type: "readOnly"; networkAccess: false }
    | {
        type: "workspaceWrite";
        writableRoots: string[];
        networkAccess: false;
        excludeTmpdirEnvVar: false;
        excludeSlashTmp: false;
      }
    | { type: "dangerFullAccess" };
  config?: Record<string, unknown>;
}

/**
 * Exact permission mapping for warm Codex `app-server` sessions.
 * Never widens permissions beyond the documented table in README / docs/SPEC.md:
 * - read-only: sandbox "read-only", approvalPolicy "never"
 * - workspace: sandbox "workspace-write" (+ extraDirs writableRoots), approvalPolicy "on-request"
 *              (unanswered or rejected approvals always decline)
 * - full:      sandbox "danger-full-access", approvalPolicy "never"
 */
export function buildCodexWarmPolicy(spec: RunSpec): CodexWarmPolicy {
  if (spec.permission === "read-only") {
    return {
      sandbox: "read-only",
      approvalPolicy: "never",
      sandboxPolicy: { type: "readOnly", networkAccess: false },
    };
  }
  if (spec.permission === "full") {
    return {
      sandbox: "danger-full-access",
      approvalPolicy: "never",
      sandboxPolicy: { type: "dangerFullAccess" },
    };
  }
  const writableRoots = [spec.cwd, ...spec.extraDirs.filter(Boolean)];
  return {
    sandbox: "workspace-write",
    approvalPolicy: "on-request",
    sandboxPolicy: {
      type: "workspaceWrite",
      writableRoots,
      networkAccess: false,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false,
    },
    ...(spec.extraDirs.length ? { config: { "sandbox_workspace_write.writable_roots": spec.extraDirs } } : {}),
  };
}

interface PendingRpc {
  resolve: (result: any) => void;
  reject: (err: Error) => void;
}

interface ActiveTurn {
  options: WarmTurnOptions;
  permission: PermissionLevel;
  turnId: string | null;
  turnStartedResolve?: () => void;
  text: string;
  lastAgentText: string;
  streamedItemIds: Set<string>;
  /** Files named by each started fileChange item: its approval request only carries the item id. */
  pendingFileChanges: Map<string, string>;
  error: string | null;
  usage: RunResult["usage"];
  cancelled: boolean;
  timedOut: boolean;
  settled: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  resolve: (result: RunResult) => void;
  reject: (err: Error) => void;
}

function describeFileChanges(changes: any[] | undefined): string {
  return (changes ?? []).map((c) => `${c.kind?.type ?? c.kind ?? "edit"} ${c.path}`).join("\n");
}

function describeCodexApproval(
  method: string,
  params: Record<string, any>,
  files: string | undefined,
): { tool: string; summary: string; note: string | null } {
  const note = agentNote(params.reason);
  if (method === "item/fileChange/requestApproval" || method === "applyPatchApproval") {
    const named = files ?? Object.keys(params.fileChanges ?? {}).join("\n");
    return { tool: "edit", summary: named || "Change files (Codex did not say which)", note };
  }
  return { tool: "shell", summary: describeOperation("shell", params), note };
}

export class CodexWarmSession implements WarmSession {
  readonly providerId = "codex" as const;
  readonly canSteer = true;
  lastUsedAt = Date.now();

  private child: ChildProcess;
  private lines: ReadlineInterface;
  private stderr = "";
  private _alive = true;
  private nextRpcId = 1;
  private pendingRpc = new Map<number, PendingRpc>();
  private codexThreadId: string | null = null;
  private activeTurn: ActiveTurn | null = null;
  private readyPromise: Promise<void>;

  constructor(
    readonly key: string,
    readonly configKey: string,
    private initialSpec: RunSpec,
    private onDead: () => void,
    binaryOverride?: { cmd: string; extraArgs?: string[] },
  ) {
    mkdirSync(initialSpec.cwd, { recursive: true });
    const cmd = binaryOverride?.cmd ?? "codex";
    const args = [...(binaryOverride?.extraArgs ?? []), "app-server"];

    this.child = spawnDetached(cmd, args, {
      cwd: initialSpec.cwd,
      stdio: ["pipe", "pipe", "pipe"],
    });

    this.lines = createInterface({ input: this.child.stdout! });
    this.lines.on("line", (line) => this.handleLine(line));
    this.child.stderr!.on("data", (chunk: Buffer) => {
      this.stderr = (this.stderr + chunk.toString()).slice(-4000);
    });
    this.child.stdin!.on("error", () => {
      // Handled by close/error listeners.
    });
    this.child.on("error", (err) => this.handleExit(null, err));
    this.child.on("close", (code) => this.handleExit(code));

    this.readyPromise = this.bootstrap();
    // Avoid unhandled rejection if caller fails before awaiting readyPromise.
    this.readyPromise.catch(() => undefined);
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

  private rpc(method: string, params: Record<string, unknown>, timeoutMs = 20_000): Promise<any> {
    if (!this._alive) return Promise.reject(new WarmTransportError("Codex app-server is not alive"));
    const id = this.nextRpcId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRpc.delete(id);
        reject(new WarmTransportError(`Codex app-server RPC ${method} timed out`));
      }, timeoutMs);
      timer.unref();
      this.pendingRpc.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      if (!this.writeJson({ jsonrpc: "2.0", id, method, params })) {
        clearTimeout(timer);
        this.pendingRpc.delete(id);
        reject(new WarmTransportError(`Failed to send RPC ${method} to Codex app-server`));
      }
    });
  }

  private notify(method: string, params: Record<string, unknown>): void {
    this.writeJson({ jsonrpc: "2.0", method, params });
  }

  private respond(id: string | number, result: unknown): void {
    this.writeJson({ jsonrpc: "2.0", id, result });
  }

  private respondError(id: string | number, code: number, message: string): void {
    this.writeJson({ jsonrpc: "2.0", id, error: { code, message } });
  }

  private async bootstrap(): Promise<void> {
    await this.rpc("initialize", {
      clientInfo: { name: "crewbase", version: VERSION },
      capabilities: { experimentalApi: false },
    });
    this.notify("initialized", {});
  }

  private async ensureThread(spec: RunSpec): Promise<string> {
    if (this.codexThreadId) return this.codexThreadId;
    const policy = buildCodexWarmPolicy(spec);
    const common = {
      cwd: spec.cwd,
      model: spec.model ?? null,
      sandbox: policy.sandbox,
      approvalPolicy: policy.approvalPolicy,
      config: policy.config ?? null,
      developerInstructions: spec.systemPrompt || null,
    };

    if (spec.sessionId) {
      try {
        const resumed = await this.rpc("thread/resume", { threadId: spec.sessionId, ...common });
        const tid = resumed?.thread?.id ?? spec.sessionId;
        if (tid) {
          this.codexThreadId = String(tid);
          return this.codexThreadId;
        }
      } catch {
        // Fall through to starting a fresh thread if the saved thread id can't be resumed.
      }
    }

    const started = await this.rpc("thread/start", common);
    const tid = started?.thread?.id;
    if (!tid) throw new WarmTransportError("Codex app-server did not return a thread id");
    this.codexThreadId = String(tid);
    return this.codexThreadId;
  }

  private handleExit(code: number | null, spawnError?: Error): void {
    if (!this._alive) return;
    this._alive = false;
    this.lines.close();

    const errMsg = spawnError
      ? spawnError.message
      : this.stderr.trim().split("\n").slice(-6).join("\n") || `Codex app-server exited with code ${code}`;

    for (const [, p] of this.pendingRpc) {
      p.reject(new WarmTransportError(errMsg));
    }
    this.pendingRpc.clear();

    const turn = this.activeTurn;
    if (turn && !turn.settled) {
      this.activeTurn = null;
      if (turn.timer) clearTimeout(turn.timer);
      turn.settled = true;
      if (turn.cancelled) {
        const resultText = (turn.lastAgentText || turn.text).trim();
        turn.options.onEvent?.({ type: "done", text: resultText });
        turn.resolve({
          ok: false,
          cancelled: true,
          text: resultText,
          sessionId: this.codexThreadId ?? this.initialSpec.sessionId,
          error: null,
          usage: turn.usage,
        });
      } else if (turn.timedOut) {
        const resultText = (turn.lastAgentText || turn.text).trim();
        turn.options.onEvent?.({ type: "done", text: resultText });
        turn.resolve({
          ok: false,
          cancelled: false,
          text: resultText,
          sessionId: this.codexThreadId ?? this.initialSpec.sessionId,
          error: `Run timed out after ${Math.round((turn.options.timeoutMs ?? 0) / 1000)}s`,
          usage: turn.usage,
        });
      } else {
        turn.reject(new WarmTransportError(errMsg, turn.text.length > 0));
      }
    }

    this.onDead();
  }

  private emitTurnEvent(turn: ActiveTurn, event: CrewEvent): void {
    if (turn.settled) return;
    if (event.type === "usage") {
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
    const msg = parseJsonLine(line);
    if (!msg) return;

    // 1. Response to one of our outgoing JSON-RPC requests.
    if (msg.id !== undefined && !msg.method) {
      const pending = this.pendingRpc.get(Number(msg.id));
      if (!pending) return;
      this.pendingRpc.delete(Number(msg.id));
      if (msg.error) {
        pending.reject(new WarmTransportError(msg.error.message || JSON.stringify(msg.error)));
      } else {
        pending.resolve(msg.result);
      }
      return;
    }

    // 2. Inbound server request (e.g. tool/command approval).
    if (msg.id !== undefined && typeof msg.method === "string") {
      void this.handleServerRequest(msg.id, msg.method, msg.params ?? {});
      return;
    }

    // 3. Server notification.
    if (typeof msg.method !== "string") return;
    const turn = this.activeTurn;
    if (!turn || turn.settled) return;

    const params = (msg.params ?? {}) as Record<string, any>;
    switch (msg.method) {
      case "turn/started":
        if (params.turn?.id) {
          turn.turnId = String(params.turn.id);
          turn.turnStartedResolve?.();
        }
        break;

      case "item/agentMessage/delta": {
        let delta = typeof params.delta === "string" ? params.delta : "";
        if (delta) {
          const itemId = params.itemId ? String(params.itemId) : null;
          // A turn can hold several messages (before and after a tool); keep them as separate paragraphs.
          if (itemId && !turn.streamedItemIds.has(itemId) && turn.text) delta = `\n\n${delta}`;
          if (itemId) turn.streamedItemIds.add(itemId);
          turn.text += delta;
          this.emitTurnEvent(turn, { type: "text", text: delta, delta: true });
        }
        break;
      }

      case "item/started": {
        const item = params.item ?? {};
        const t = item.type;
        if (t === "commandExecution" || t === "command_execution") {
          this.emitTurnEvent(turn, { type: "tool", id: item.id, name: "shell", input: { command: item.command } });
        } else if (t === "mcpToolCall" || t === "mcp_tool_call") {
          this.emitTurnEvent(turn, {
            type: "tool",
            id: item.id,
            name: `${item.server}.${item.tool}`,
            input: item.arguments,
          });
        } else if (t === "webSearch" || t === "web_search") {
          this.emitTurnEvent(turn, { type: "tool", id: item.id, name: "web_search", input: { query: item.query } });
        } else if (t === "fileChange" || t === "file_change") {
          turn.pendingFileChanges.set(String(item.id), describeFileChanges(item.changes));
        }
        break;
      }

      case "item/completed": {
        const item = params.item ?? {};
        const t = item.type;
        if ((t === "agentMessage" || t === "agent_message") && item.text) {
          turn.lastAgentText = item.text;
          if (!turn.streamedItemIds.has(String(item.id ?? ""))) {
            const prefix = turn.text ? "\n\n" : "";
            turn.text += prefix + item.text;
            this.emitTurnEvent(turn, { type: "text", text: item.text, delta: false });
          }
        } else if (t === "commandExecution" || t === "command_execution") {
          const exitCode = item.exitCode ?? item.exit_code;
          this.emitTurnEvent(turn, {
            type: "tool_result",
            id: item.id,
            output: stringify(item.aggregatedOutput ?? item.aggregated_output ?? ""),
            isError: typeof exitCode === "number" && exitCode !== 0,
          });
        } else if (t === "fileChange" || t === "file_change") {
          const files = describeFileChanges(item.changes);
          this.emitTurnEvent(turn, { type: "tool", id: item.id, name: "edit", input: { files } });
          this.emitTurnEvent(turn, {
            type: "tool_result",
            id: item.id,
            output: files,
            isError: item.status === "failed" || item.status === "declined",
          });
        } else if (t === "mcpToolCall" || t === "mcp_tool_call" || t === "webSearch" || t === "web_search") {
          this.emitTurnEvent(turn, {
            type: "tool_result",
            id: item.id,
            output: stringify(item.result ?? item.error?.message ?? ""),
            isError: item.status === "failed",
          });
        }
        break;
      }

      case "thread/tokenUsage/updated": {
        const u = params.tokenUsage?.last ?? params.tokenUsage?.total;
        if (u) {
          this.emitTurnEvent(turn, {
            type: "usage",
            inputTokens: u.inputTokens ?? u.input_tokens,
            outputTokens: u.outputTokens ?? u.output_tokens,
          });
        }
        break;
      }

      case "error": {
        if (!params.willRetry) {
          this.emitTurnEvent(turn, {
            type: "error",
            message: params.error?.message ?? params.message ?? "Codex error",
          });
        }
        break;
      }

      case "turn/completed": {
        const status = params.turn?.status;
        if (status === "failed") {
          this.emitTurnEvent(turn, {
            type: "error",
            message: params.turn?.error?.message ?? turn.error ?? "Codex turn failed",
          });
        }
        const resultText = (turn.text || turn.lastAgentText).trim();
        this.finishTurn(turn, resultText);
        break;
      }
    }
  }

  private async handleServerRequest(id: string | number, method: string, params: Record<string, any>): Promise<void> {
    const turn = this.activeTurn;
    const isV2Approval =
      method === "item/commandExecution/requestApproval" || method === "item/fileChange/requestApproval";
    const isV1Approval = method === "execCommandApproval" || method === "applyPatchApproval";

    if (!isV2Approval && !isV1Approval) {
      if (method === "item/permissions/requestApproval") {
        this.respond(id, { permissions: {} });
      } else {
        this.respondError(id, -32601, `Unsupported request: ${method}`);
      }
      return;
    }

    // Never widen read-only permissions; unanswered/errored approvals ALWAYS deny.
    let decision: "allow" | "deny" = "deny";
    if (turn && turn.permission === "workspace" && turn.options.onApproval && !turn.settled && !turn.cancelled) {
      const files = turn.pendingFileChanges.get(String(params.itemId ?? ""));
      const { tool, summary, note } = describeCodexApproval(method, params, files);
      try {
        decision = await turn.options.onApproval({
          id: String(id),
          tool,
          summary,
          note,
          input: files ? { ...params, files: files.split("\n") } : params,
        });
      } catch {
        decision = "deny";
      }
    }

    if (isV2Approval) {
      this.respond(id, { decision: decision === "allow" && turn && !turn.cancelled ? "accept" : "decline" });
    } else {
      this.respond(id, { decision: decision === "allow" && turn && !turn.cancelled ? "approved" : "denied" });
    }
  }

  private finishTurn(turn: ActiveTurn, resultText: string): void {
    if (turn.settled) return;
    turn.settled = true;
    this.activeTurn = null;
    this.lastUsedAt = Date.now();
    if (turn.timer) clearTimeout(turn.timer);
    const ok = !turn.cancelled && !turn.error;
    turn.options.onEvent?.({ type: "done", text: resultText });
    turn.resolve({
      ok,
      cancelled: turn.cancelled,
      text: resultText,
      sessionId: this.codexThreadId ?? this.initialSpec.sessionId,
      error: turn.error,
      usage: turn.usage,
    });
  }

  runTurn(spec: RunSpec, options: WarmTurnOptions): WarmRunHandle {
    if (!this._alive) {
      return {
        warm: true,
        canSteer: true,
        cancel() {},
        done: Promise.reject(new WarmTransportError("Codex warm session is not alive")),
      };
    }
    if (this.activeTurn) {
      return {
        warm: true,
        canSteer: true,
        cancel() {},
        done: Promise.reject(new WarmTransportError("Codex warm session is busy")),
      };
    }

    this.lastUsedAt = Date.now();
    let resolveTurn!: (r: RunResult) => void;
    let rejectTurn!: (e: Error) => void;
    const done = new Promise<RunResult>((resolve, reject) => {
      resolveTurn = resolve;
      rejectTurn = reject;
    });

    let resolveTurnStarted!: () => void;
    const turnStarted = new Promise<void>((resolve) => {
      resolveTurnStarted = resolve;
    });

    const turn: ActiveTurn = {
      options,
      permission: spec.permission,
      turnId: null,
      turnStartedResolve: resolveTurnStarted,
      text: "",
      lastAgentText: "",
      streamedItemIds: new Set(),
      pendingFileChanges: new Map(),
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

    void (async () => {
      await this.readyPromise;
      if (turn.settled || !this._alive) return;
      const threadId = await this.ensureThread(spec);
      if (turn.settled || !this._alive) return;
      this.emitTurnEvent(turn, { type: "session", sessionId: threadId });

      const policy = buildCodexWarmPolicy(spec);
      const res = await this.rpc("turn/start", {
        threadId,
        input: [{ type: "text", text: spec.prompt, text_elements: [] }],
        cwd: spec.cwd,
        model: spec.model ?? null,
        approvalPolicy: policy.approvalPolicy,
        sandboxPolicy: policy.sandboxPolicy,
      });
      if (res?.turn?.id && !turn.turnId) {
        turn.turnId = String(res.turn.id);
        resolveTurnStarted();
      }
    })().catch((err) => {
      resolveTurnStarted();
      if (turn.settled) return;
      this.activeTurn = null;
      turn.settled = true;
      if (turn.timer) clearTimeout(turn.timer);
      turn.reject(err instanceof Error ? err : new WarmTransportError(String(err)));
    });

    return {
      warm: true,
      canSteer: true,
      steer: async (text: string): Promise<boolean> => {
        if (!turn.turnId && this._alive && !turn.settled) {
          await Promise.race([turnStarted, new Promise<void>((r) => setTimeout(r, 3000))]);
        }
        if (!this._alive || turn.settled || !this.codexThreadId || !turn.turnId) return false;
        try {
          await this.rpc("turn/steer", {
            threadId: this.codexThreadId,
            expectedTurnId: turn.turnId,
            input: [{ type: "text", text, text_elements: [] }],
          });
          return true;
        } catch {
          return false;
        }
      },
      cancel: () => {
        if (turn.settled) return;
        turn.cancelled = true;
        if (this.codexThreadId && turn.turnId && this._alive) {
          this.rpc("turn/interrupt", { threadId: this.codexThreadId, turnId: turn.turnId }, 1000).catch(() => undefined);
        }
        // Always terminate the whole process group so no child shells outlive cancel.
        // The saved sessionId lets the next message resume cleanly.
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
      const resultText = (turn.lastAgentText || turn.text).trim();
      turn.options.onEvent?.({ type: "done", text: resultText });
      turn.resolve({
        ok: false,
        cancelled: turn.cancelled,
        text: resultText,
        sessionId: this.codexThreadId ?? this.initialSpec.sessionId,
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
