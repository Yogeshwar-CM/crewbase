import type { ChildProcess } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createInterface, type Interface as ReadlineInterface } from "node:readline";
import type { CrewEvent, PermissionLevel } from "../core/types.js";
import { parseJsonLine, stringify, type RunSpec } from "../providers/types.js";
import { spawnDetached, terminateProcessTree } from "./process.js";
import type { RunResult } from "./runner.js";
import {
  WarmTransportError,
  type WarmRunHandle,
  type WarmSession,
  type WarmTurnOptions,
} from "./warm-types.js";

/**
 * Exact permission mapping for warm Claude Code sessions.
 * Never widens permissions beyond the documented table in README / docs/SPEC.md:
 * - read-only: --permission-mode plan --permission-prompts none (no prompts can escalate)
 * - workspace: --permission-mode acceptEdits --permission-prompt-tool stdio (edits accepted; risky tools ask user)
 * - full:      --dangerously-skip-permissions
 */
export function buildClaudeWarmArgs(spec: RunSpec): string[] {
  const args = [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
  ];
  if (spec.sessionId) args.push("--resume", spec.sessionId);
  if (spec.model) args.push("--model", spec.model);
  if (spec.systemPrompt) args.push("--append-system-prompt", spec.systemPrompt);
  for (const dir of spec.extraDirs) args.push("--add-dir", dir);

  if (spec.permission === "read-only") {
    args.push("--permission-mode", "plan", "--permission-prompts", "none");
  } else if (spec.permission === "workspace") {
    args.push("--permission-mode", "acceptEdits", "--permission-prompt-tool", "stdio");
  } else {
    args.push("--dangerously-skip-permissions");
  }
  return args;
}

interface ActiveTurn {
  options: WarmTurnOptions;
  permission: PermissionLevel;
  sessionId: string | null;
  text: string;
  lastAssistantText: string;
  streamedTextInMessage: boolean;
  needsParagraphBreak: boolean;
  seenToolIds: Set<string>;
  error: string | null;
  usage: RunResult["usage"];
  cancelled: boolean;
  timedOut: boolean;
  settled: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  resolve: (result: RunResult) => void;
  reject: (err: Error) => void;
}

function summarizeApproval(tool: string, input: unknown, description?: string): string {
  if (description && typeof description === "string") return description;
  if (input && typeof input === "object") {
    const rec = input as Record<string, unknown>;
    if (typeof rec.command === "string") return rec.command;
    if (typeof rec.file_path === "string") return rec.file_path;
    if (typeof rec.path === "string") return rec.path;
  }
  return `${tool} approval requested`;
}

export class ClaudeWarmSession implements WarmSession {
  readonly providerId = "claude" as const;
  readonly canSteer = false;
  lastUsedAt = Date.now();

  private child: ChildProcess;
  private lines: ReadlineInterface;
  private stderr = "";
  private _alive = true;
  private activeTurn: ActiveTurn | null = null;
  private sessionId: string | null;
  private initPromise: Promise<void>;
  private initResolved = false;
  private initResolve!: () => void;
  private initReject!: (err: Error) => void;

  constructor(
    readonly key: string,
    readonly configKey: string,
    spec: RunSpec,
    private onDead: () => void,
    binaryOverride?: { cmd: string; extraArgs?: string[] },
  ) {
    mkdirSync(spec.cwd, { recursive: true });
    this.sessionId = spec.sessionId;
    const cmd = binaryOverride?.cmd ?? "claude";
    const args = [...(binaryOverride?.extraArgs ?? []), ...buildClaudeWarmArgs(spec)];

    this.child = spawnDetached(cmd, args, {
      cwd: spec.cwd,
      stdio: ["pipe", "pipe", "pipe"],
    });

    this.initPromise = new Promise<void>((resolve, reject) => {
      this.initResolve = () => {
        if (this.initResolved) return;
        this.initResolved = true;
        resolve();
      };
      this.initReject = (err: Error) => {
        if (this.initResolved) return;
        this.initResolved = true;
        reject(err);
      };
    });
    // Prevent unhandled rejection if startup fails before runTurn awaits initPromise.
    this.initPromise.catch(() => undefined);

    this.lines = createInterface({ input: this.child.stdout! });
    this.lines.on("line", (line) => this.handleLine(line));
    this.child.stderr!.on("data", (chunk: Buffer) => {
      this.stderr = (this.stderr + chunk.toString()).slice(-4000);
    });
    this.child.stdin!.on("error", () => {
      // Handled by process close/error events.
    });

    this.child.on("error", (err) => this.handleExit(null, err));
    this.child.on("close", (code) => this.handleExit(code));

    // Send SDK-style initialize handshake to confirm stream-json control channel works.
    this.writeFrame({
      type: "control_request",
      request_id: "crewbase-init",
      request: { subtype: "initialize" },
    });
    const initTimer = setTimeout(() => {
      if (!this.initResolved) {
        this.initReject(new WarmTransportError("Claude warm session initialize timed out"));
      }
    }, 15_000);
    initTimer.unref();
    this.initPromise.finally(() => clearTimeout(initTimer));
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

  private writeFrame(frame: unknown): boolean {
    if (!this._alive || !this.child.stdin || this.child.stdin.destroyed) return false;
    try {
      this.child.stdin.write(JSON.stringify(frame) + "\n");
      return true;
    } catch {
      return false;
    }
  }

  private handleExit(code: number | null, spawnError?: Error): void {
    if (!this._alive) return;
    this._alive = false;
    this.lines.close();

    const errMsg = spawnError
      ? spawnError.message
      : this.stderr.trim().split("\n").slice(-6).join("\n") || `Claude warm session exited with code ${code}`;

    if (!this.initResolved) {
      this.initReject(new WarmTransportError(errMsg));
    }

    const turn = this.activeTurn;
    if (turn && !turn.settled) {
      this.activeTurn = null;
      if (turn.timer) clearTimeout(turn.timer);
      turn.settled = true;
      if (turn.cancelled) {
        const resultText = (turn.lastAssistantText || turn.text).trim();
        turn.options.onEvent?.({ type: "done", text: resultText });
        turn.resolve({
          ok: false,
          cancelled: true,
          text: resultText,
          sessionId: turn.sessionId ?? this.sessionId,
          error: null,
          usage: turn.usage,
        });
      } else if (turn.timedOut) {
        const resultText = (turn.lastAssistantText || turn.text).trim();
        turn.options.onEvent?.({ type: "done", text: resultText });
        turn.resolve({
          ok: false,
          cancelled: false,
          text: resultText,
          sessionId: turn.sessionId ?? this.sessionId,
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
    switch (event.type) {
      case "session":
        this.sessionId = event.sessionId;
        turn.sessionId = event.sessionId;
        break;
      case "usage":
        turn.usage = {
          inputTokens: event.inputTokens ?? turn.usage.inputTokens,
          outputTokens: event.outputTokens ?? turn.usage.outputTokens,
          costUsd: event.costUsd ?? turn.usage.costUsd,
        };
        break;
      case "error":
        turn.error = event.message;
        break;
    }
    turn.options.onEvent?.(event);
  }

  private handleLine(line: string): void {
    const event = parseJsonLine(line);
    if (!event) return;

    if (event.type === "control_response" && event.response?.request_id === "crewbase-init") {
      if (event.response?.subtype === "error") {
        this.initReject(new WarmTransportError(String(event.response?.error ?? "Claude initialize failed")));
      } else {
        this.initResolve();
      }
      return;
    }

    // Some Claude builds emit system init before or without control_response.
    if (event.type === "system" && event.subtype === "init") {
      if (event.session_id) this.sessionId = event.session_id;
      this.initResolve();
      if (this.activeTurn && event.session_id) {
        this.emitTurnEvent(this.activeTurn, { type: "session", sessionId: event.session_id });
      }
      return;
    }

    const turn = this.activeTurn;
    if (!turn || turn.settled) return;

    if (event.type === "control_request") {
      void this.handleControlRequest(turn, event);
      return;
    }

    switch (event.type) {
      case "stream_event": {
        const inner = event.event;
        if (!inner) break;
        if (inner.type === "message_start") {
          turn.streamedTextInMessage = false;
        } else if (inner.type === "content_block_delta" && inner.delta?.type === "text_delta" && inner.delta.text) {
          let chunk = String(inner.delta.text);
          if (turn.needsParagraphBreak && turn.text.length > 0 && !turn.text.endsWith("\n")) {
            chunk = "\n\n" + chunk;
          }
          turn.needsParagraphBreak = false;
          turn.streamedTextInMessage = true;
          turn.text += chunk;
          this.emitTurnEvent(turn, { type: "text", text: chunk, delta: true });
        }
        break;
      }

      case "assistant": {
        for (const part of event.message?.content ?? []) {
          if (part.type === "text" && part.text) {
            turn.lastAssistantText = part.text;
            if (!turn.streamedTextInMessage) {
              const prefix = turn.text ? "\n\n" : "";
              turn.text += prefix + part.text;
              this.emitTurnEvent(turn, { type: "text", text: part.text, delta: false });
            }
          } else if (part.type === "tool_use" && part.id && !turn.seenToolIds.has(part.id)) {
            turn.seenToolIds.add(part.id);
            turn.needsParagraphBreak = true;
            this.emitTurnEvent(turn, { type: "tool", id: part.id, name: part.name, input: part.input });
          }
        }
        break;
      }

      case "user": {
        for (const part of event.message?.content ?? []) {
          if (part.type === "tool_result") {
            this.emitTurnEvent(turn, {
              type: "tool_result",
              id: part.tool_use_id,
              output: stringify(part.content),
              isError: Boolean(part.is_error),
            });
          }
        }
        break;
      }

      case "result": {
        if (event.session_id) {
          this.emitTurnEvent(turn, { type: "session", sessionId: event.session_id });
        }
        this.emitTurnEvent(turn, {
          type: "usage",
          inputTokens: event.usage?.input_tokens,
          outputTokens: event.usage?.output_tokens,
          costUsd: event.total_cost_usd,
        });
        if (event.is_error || (event.subtype && event.subtype !== "success")) {
          this.emitTurnEvent(turn, {
            type: "error",
            message: stringify(event.result) || `Claude Code ended with ${event.subtype}`,
          });
        }
        const resultText = (
          typeof event.result === "string" && event.result.trim()
            ? event.result
            : turn.lastAssistantText || turn.text
        ).trim();
        this.finishTurn(turn, resultText);
        break;
      }
    }
  }

  private async handleControlRequest(turn: ActiveTurn, event: Record<string, any>): Promise<void> {
    const requestId = String(event.request_id ?? "");
    const req = event.request ?? {};
    if (req.subtype !== "can_use_tool") {
      this.writeFrame({
        type: "control_response",
        response: { subtype: "error", request_id: requestId, error: `Unsupported control_request: ${req.subtype}` },
      });
      return;
    }

    // Never widen read-only permissions; unhandled or errored approvals ALWAYS deny.
    let decision: "allow" | "deny" = "deny";
    if (turn.permission === "workspace" && turn.options.onApproval && !turn.settled && !turn.cancelled) {
      try {
        decision = await turn.options.onApproval({
          id: requestId,
          tool: String(req.tool_name ?? "tool"),
          summary: summarizeApproval(String(req.tool_name ?? "tool"), req.input, req.description),
          input: req.input ?? {},
        });
      } catch {
        decision = "deny";
      }
    }

    if (decision === "allow" && !turn.settled && !turn.cancelled) {
      this.writeFrame({
        type: "control_response",
        response: {
          subtype: "success",
          request_id: requestId,
          response: { behavior: "allow", updatedInput: req.input ?? {} },
        },
      });
    } else {
      this.writeFrame({
        type: "control_response",
        response: {
          subtype: "success",
          request_id: requestId,
          response: { behavior: "deny", message: "Denied by user" },
        },
      });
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
      sessionId: turn.sessionId ?? this.sessionId,
      error: turn.error,
      usage: turn.usage,
    });
  }

  runTurn(spec: RunSpec, options: WarmTurnOptions): WarmRunHandle {
    if (!this._alive) {
      return {
        warm: true,
        canSteer: false,
        cancel() {},
        done: Promise.reject(new WarmTransportError("Claude warm session is not alive")),
      };
    }
    if (this.activeTurn) {
      return {
        warm: true,
        canSteer: false,
        cancel() {},
        done: Promise.reject(new WarmTransportError("Claude warm session is busy")),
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
      lastAssistantText: "",
      streamedTextInMessage: false,
      needsParagraphBreak: false,
      seenToolIds: new Set(),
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

    void this.initPromise
      .then(() => {
        if (turn.settled || !this._alive) return;
        const ok = this.writeFrame({
          type: "user",
          message: { role: "user", content: spec.prompt },
        });
        if (!ok && !turn.settled) {
          this.activeTurn = null;
          turn.settled = true;
          if (turn.timer) clearTimeout(turn.timer);
          turn.reject(new WarmTransportError("Failed to write user turn to Claude warm session"));
        }
      })
      .catch((err) => {
        if (turn.settled) return;
        this.activeTurn = null;
        turn.settled = true;
        if (turn.timer) clearTimeout(turn.timer);
        turn.reject(err instanceof Error ? err : new WarmTransportError(String(err)));
      });

    return {
      warm: true,
      canSteer: false,
      cancel: () => {
        if (turn.settled) return;
        turn.cancelled = true;
        // Kill the entire process group so no spawned tool subshells survive.
        // The saved sessionId remains intact so the next message resumes cleanly.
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
      const resultText = (turn.lastAssistantText || turn.text).trim();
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
