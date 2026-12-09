import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createInterface } from "node:readline";
import type { CrewEvent } from "../core/types.js";
import type { Provider, RunSpec } from "../providers/types.js";

export interface RunHandle {
  cancel(): void;
  done: Promise<RunResult>;
}

export interface RunResult {
  ok: boolean;
  cancelled: boolean;
  text: string;
  sessionId: string | null;
  error: string | null;
  usage: { inputTokens?: number; outputTokens?: number; costUsd?: number };
}

export interface RunOptions {
  timeoutMs?: number;
  onEvent?: (event: CrewEvent) => void;
}

/** Providers whose `text` events are deltas to append; the rest send whole chunks. */
const DELTA_PROVIDERS = new Set(["gemini", "mock"]);

function killTree(child: ChildProcess, signal: NodeJS.Signals): void {
  if (!child.pid || child.exitCode !== null) return;
  try {
    if (process.platform !== "win32") process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    child.kill(signal);
  }
}

export function startRun(provider: Provider, spec: RunSpec, options: RunOptions = {}): RunHandle {
  const { cmd, args, env } = provider.command(spec);
  mkdirSync(spec.cwd, { recursive: true });
  const parse = provider.createParser();
  const delta = DELTA_PROVIDERS.has(provider.id);

  let text = "";
  let finalText: string | undefined;
  let sessionId: string | null = spec.sessionId;
  let error: string | null = null;
  let usage: RunResult["usage"] = {};
  let cancelled = false;
  let timedOut = false;
  let stderr = "";

  const child = spawn(cmd, args, {
    cwd: spec.cwd,
    env: { ...process.env, ...env, CREWBASE: "1" },
    stdio: ["ignore", "pipe", "pipe"],
    detached: process.platform !== "win32",
  });

  const emit = (event: CrewEvent) => {
    switch (event.type) {
      case "session":
        sessionId = event.sessionId;
        break;
      case "text":
        text = delta ? text + event.text : text ? `${text}\n\n${event.text}` : event.text;
        break;
      case "usage":
        usage = {
          inputTokens: event.inputTokens ?? usage.inputTokens,
          outputTokens: event.outputTokens ?? usage.outputTokens,
          costUsd: event.costUsd ?? usage.costUsd,
        };
        break;
      case "error":
        error = event.message;
        break;
      case "done":
        if (event.text) finalText = event.text;
        return;
    }
    options.onEvent?.(event);
  };

  const lines = createInterface({ input: child.stdout! });
  lines.on("line", (line) => {
    for (const event of parse(line)) emit(event);
  });
  child.stderr!.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-4000);
  });

  const timer = options.timeoutMs
    ? setTimeout(() => {
        timedOut = true;
        killTree(child, "SIGTERM");
        setTimeout(() => killTree(child, "SIGKILL"), 3000).unref();
      }, options.timeoutMs)
    : null;

  const done = new Promise<RunResult>((resolve) => {
    let settled = false;
    const finish = (code: number | null, spawnError?: Error) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      lines.close();
      if (spawnError) {
        const missing = (spawnError as NodeJS.ErrnoException).code === "ENOENT";
        error = missing ? `${provider.label} CLI not found (${cmd}). ${provider.installHint}` : spawnError.message;
      } else if (cancelled) {
        error = null;
      } else if (timedOut) {
        error = `Run timed out after ${Math.round((options.timeoutMs ?? 0) / 1000)}s`;
      } else if (code !== 0 && !error) {
        error = stderr.trim().split("\n").slice(-6).join("\n") || `${provider.label} exited with code ${code}`;
      }
      const resultText = (finalText ?? text).trim();
      const ok = !cancelled && !error;
      options.onEvent?.({ type: "done", text: resultText });
      resolve({ ok, cancelled, text: resultText, sessionId, error, usage });
    };
    child.on("error", (e) => finish(null, e));
    child.on("close", (code) => finish(code));
  });

  return {
    cancel() {
      if (cancelled) return;
      cancelled = true;
      killTree(child, "SIGTERM");
      setTimeout(() => killTree(child, "SIGKILL"), 3000).unref();
    },
    done,
  };
}
