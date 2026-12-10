import type { CrewEvent } from "../core/types.js";
import { inlineSystemPrompt, parseJsonLine, stringify, type Provider } from "./types.js";

const PERMISSION_ARGS = {
  "read-only": ["-s", "read-only"],
  workspace: ["-s", "workspace-write"],
  full: ["--dangerously-bypass-approvals-and-sandbox"],
} as const;

export const codex: Provider = {
  id: "codex",
  label: "Codex",
  binary: "codex",
  installHint: "npm i -g @openai/codex, then run `codex login`",
  versionArgs: ["--version"],

  command(spec) {
    const prompt = inlineSystemPrompt(spec);
    const args = ["exec"];
    if (spec.sessionId) args.push("resume", spec.sessionId);
    args.push("--json", "--skip-git-repo-check");
    if (spec.model) args.push("-m", spec.model);
    if (spec.sessionId) {
      // `codex exec resume` does not accept -s; pass the policy through config instead.
      const sandbox = spec.permission === "read-only" ? "read-only" : "workspace-write";
      if (spec.permission === "full") args.push("--dangerously-bypass-approvals-and-sandbox");
      else args.push("-c", `sandbox_mode="${sandbox}"`);
      // ...and it has no --add-dir, so the bot home (MEMORY.md) is made writable the same way.
      if (spec.permission === "workspace" && spec.extraDirs.length) {
        args.push("-c", `sandbox_workspace_write.writable_roots=${JSON.stringify(spec.extraDirs)}`);
      }
    } else {
      args.push("-C", spec.cwd, ...PERMISSION_ARGS[spec.permission]);
      if (spec.permission === "workspace") for (const dir of spec.extraDirs) args.push("--add-dir", dir);
    }
    args.push("-c", 'approval_policy="never"');
    args.push(prompt);
    return { cmd: "codex", args };
  },

  createParser() {
    let finalText = "";
    return (line) => {
      const event = parseJsonLine(line);
      if (!event) return [];
      const out: CrewEvent[] = [];
      const item = event.item ?? {};
      switch (event.type) {
        case "thread.started":
          if (event.thread_id) out.push({ type: "session", sessionId: event.thread_id });
          break;
        case "item.started":
          if (item.type === "command_execution") {
            out.push({ type: "tool", id: item.id, name: "shell", input: { command: item.command } });
          } else if (item.type === "mcp_tool_call") {
            out.push({ type: "tool", id: item.id, name: `${item.server}.${item.tool}`, input: item.arguments });
          } else if (item.type === "web_search") {
            out.push({ type: "tool", id: item.id, name: "web_search", input: { query: item.query } });
          }
          break;
        case "item.completed":
          if (item.type === "agent_message" && item.text) {
            out.push({ type: "text", text: item.text });
            finalText = item.text;
          } else if (item.type === "command_execution") {
            out.push({
              type: "tool_result",
              id: item.id,
              output: stringify(item.aggregated_output),
              isError: typeof item.exit_code === "number" && item.exit_code !== 0,
            });
          } else if (item.type === "file_change") {
            const files = (item.changes ?? []).map((c: any) => `${c.kind ?? "edit"} ${c.path}`).join("\n");
            out.push({ type: "tool", id: item.id, name: "edit", input: { files } });
            out.push({ type: "tool_result", id: item.id, output: files, isError: item.status === "failed" });
          } else if (item.type === "mcp_tool_call" || item.type === "web_search") {
            out.push({ type: "tool_result", id: item.id, output: stringify(item.result ?? ""), isError: item.status === "failed" });
          } else if (item.type === "error" && item.message) {
            out.push({ type: "error", message: item.message });
          }
          break;
        case "turn.completed":
          out.push({
            type: "usage",
            inputTokens: event.usage?.input_tokens,
            outputTokens: event.usage?.output_tokens,
          });
          out.push({ type: "done", text: finalText });
          break;
        case "turn.failed":
          out.push({ type: "error", message: event.error?.message ?? "Codex turn failed" });
          break;
        case "error":
          out.push({ type: "error", message: event.message ?? "Codex error" });
          break;
      }
      return out;
    };
  },
};
