import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CrewEvent } from "../src/core/types.js";
import { claude } from "../src/providers/claude.js";
import { codex } from "../src/providers/codex.js";
import { gemini } from "../src/providers/gemini.js";
import { opencode } from "../src/providers/opencode.js";
import type { Provider, RunSpec } from "../src/providers/types.js";

const fixture = (name: string) => readFileSync(join(__dirname, "fixtures", name), "utf8").split("\n");

function parseAll(provider: Provider, lines: string[]): CrewEvent[] {
  const parse = provider.createParser();
  return lines.flatMap((l) => parse(l));
}

const spec: RunSpec = {
  prompt: "hello",
  systemPrompt: "You are Scout.",
  cwd: "/tmp/ws",
  model: null,
  permission: "workspace",
  sessionId: null,
  extraDirs: ["/tmp/home"],
};

describe("claude adapter", () => {
  it("parses a real Claude Code stream-json run", () => {
    const events = parseAll(claude, fixture("claude.jsonl"));
    expect(events.find((e) => e.type === "session")).toMatchObject({ sessionId: expect.any(String) });
    expect(events.filter((e) => e.type === "text").map((e: any) => e.text)).toEqual(["hi"]);
    expect(events.at(-1)).toEqual({ type: "done", text: "hi" });
    expect(events.find((e) => e.type === "usage")).toMatchObject({ costUsd: expect.any(Number) });
  });

  it("maps tool_use and tool_result blocks", () => {
    const events = parseAll(claude, [
      JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "tu1", name: "Bash", input: { command: "ls" } }] } }),
      JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "tu1", content: [{ type: "text", text: "a.txt" }], is_error: false }] } }),
    ]);
    expect(events).toEqual([
      { type: "tool", id: "tu1", name: "Bash", input: { command: "ls" } },
      { type: "tool_result", id: "tu1", output: "a.txt", isError: false },
    ]);
  });

  it("builds resume + permission flags", () => {
    const { args } = claude.command({ ...spec, sessionId: "s1", model: "sonnet", permission: "read-only" });
    expect(args).toEqual(expect.arrayContaining(["--resume", "s1", "--model", "sonnet", "--permission-mode", "plan", "--add-dir", "/tmp/home"]));
    expect(args).toContain("--append-system-prompt");
    expect(claude.command({ ...spec, permission: "full" }).args).toContain("--dangerously-skip-permissions");
  });
});

describe("codex adapter", () => {
  it("parses a real codex exec --json run", () => {
    const events = parseAll(codex, fixture("codex.jsonl"));
    expect(events[0]).toEqual({ type: "session", sessionId: "01a25c01-c36c-79d3-99e3-a970435df64f" });
    expect(events).toContainEqual({ type: "text", text: "hi" });
    expect(events.at(-1)).toEqual({ type: "done", text: "hi" });
  });

  it("maps command executions to tool events", () => {
    const events = parseAll(codex, [
      JSON.stringify({ type: "item.started", item: { id: "c1", type: "command_execution", command: "ls" } }),
      JSON.stringify({ type: "item.completed", item: { id: "c1", type: "command_execution", command: "ls", aggregated_output: "x", exit_code: 1 } }),
    ]);
    expect(events).toEqual([
      { type: "tool", id: "c1", name: "shell", input: { command: "ls" } },
      { type: "tool_result", id: "c1", output: "x", isError: true },
    ]);
  });

  it("inlines the system prompt on a new session and resumes with config sandbox", () => {
    const fresh = codex.command(spec).args;
    expect(fresh.slice(0, 1)).toEqual(["exec"]);
    expect(fresh.at(-1)).toContain("You are Scout.");
    expect(fresh).toEqual(expect.arrayContaining(["-s", "workspace-write", "-C", "/tmp/ws"]));
    const resumed = codex.command({ ...spec, sessionId: "t1" }).args;
    expect(resumed.slice(0, 3)).toEqual(["exec", "resume", "t1"]);
    expect(resumed).not.toContain("-s");
    expect(resumed.at(-1)).toBe("hello");
  });

  it("lets workspace bots write their memory dir on new and resumed sessions", () => {
    expect(codex.command(spec).args).toEqual(expect.arrayContaining(["--add-dir", "/tmp/home"]));
    const resumed = codex.command({ ...spec, sessionId: "t1" }).args;
    expect(resumed).not.toContain("--add-dir");
    expect(resumed).toEqual(expect.arrayContaining(["-c", 'sandbox_workspace_write.writable_roots=["/tmp/home"]']));
    expect(codex.command({ ...spec, permission: "read-only" }).args).not.toContain("--add-dir");
  });
});

describe("gemini adapter", () => {
  it("accumulates delta messages and tool calls", () => {
    const events = parseAll(gemini, [
      JSON.stringify({ type: "init", session_id: "g1", model: "gemini-pro" }),
      JSON.stringify({ type: "message", role: "user", content: "hello" }),
      JSON.stringify({ type: "message", role: "assistant", content: "Hel", delta: true }),
      JSON.stringify({ type: "message", role: "assistant", content: "lo", delta: true }),
      JSON.stringify({ type: "tool_use", tool_name: "read_file", tool_id: "r1", parameters: { path: "a" } }),
      JSON.stringify({ type: "tool_result", tool_id: "r1", status: "success", output: "ok" }),
      JSON.stringify({ type: "result", status: "success", stats: { input_tokens: 10, output_tokens: 2 } }),
    ]);
    expect(events[0]).toEqual({ type: "session", sessionId: "g1" });
    expect(events.filter((e) => e.type === "text")).toHaveLength(2);
    expect(events).toContainEqual({ type: "tool_result", id: "r1", output: "ok", isError: false });
    expect(events.at(-1)).toEqual({ type: "done", text: "Hello" });
  });

  it("treats warning-severity error events as non-fatal", () => {
    const events = parseAll(gemini, [
      JSON.stringify({ type: "error", severity: "warning", message: "Retrying after rate limit" }),
      JSON.stringify({ type: "error", severity: "error", message: "Maximum session turns exceeded" }),
    ]);
    expect(events).toEqual([{ type: "error", message: "Maximum session turns exceeded" }]);
  });
});

describe("opencode adapter", () => {
  it("emits the session once and cumulative usage", () => {
    const events = parseAll(opencode, [
      JSON.stringify({ type: "step_start", sessionID: "ses_1", part: {} }),
      JSON.stringify({ type: "text", sessionID: "ses_1", part: { text: "done" } }),
      JSON.stringify({ type: "step_finish", sessionID: "ses_1", part: { tokens: { input: 5, output: 1 }, cost: 0.01 } }),
    ]);
    expect(events.filter((e) => e.type === "session")).toHaveLength(1);
    expect(events).toContainEqual({ type: "text", text: "done" });
    expect(events.at(-1)).toEqual({ type: "usage", inputTokens: 5, outputTokens: 1, costUsd: 0.01 });
  });

  it("surfaces auth errors", () => {
    const events = parseAll(opencode, [
      JSON.stringify({ type: "error", sessionID: "s", error: { type: "provider.auth", message: "invalid x-api-key" } }),
    ]);
    expect(events).toContainEqual({ type: "error", message: "invalid x-api-key" });
  });
});
