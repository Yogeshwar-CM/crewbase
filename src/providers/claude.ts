import type { CrewEvent } from "../core/types.js";
import { parseJsonLine, stringify, type Provider } from "./types.js";

const PERMISSION_ARGS = {
  "read-only": ["--permission-mode", "plan"],
  workspace: ["--permission-mode", "acceptEdits"],
  full: ["--dangerously-skip-permissions"],
} as const;

export const claude: Provider = {
  id: "claude",
  label: "Claude Code",
  binary: "claude",
  installHint: "npm i -g @anthropic-ai/claude-code, then run `claude` once to log in",
  versionArgs: ["--version"],

  command(spec) {
    const args = ["-p", spec.prompt, "--output-format", "stream-json", "--verbose"];
    if (spec.sessionId) args.push("--resume", spec.sessionId);
    if (spec.model) args.push("--model", spec.model);
    if (spec.systemPrompt) args.push("--append-system-prompt", spec.systemPrompt);
    for (const dir of spec.extraDirs) args.push("--add-dir", dir);
    args.push(...PERMISSION_ARGS[spec.permission]);
    return { cmd: "claude", args };
  },

  createParser() {
    let finalText = "";
    return (line) => {
      const event = parseJsonLine(line);
      if (!event) return [];
      const out: CrewEvent[] = [];
      switch (event.type) {
        case "system":
          if (event.subtype === "init" && event.session_id) out.push({ type: "session", sessionId: event.session_id });
          break;
        case "assistant":
          for (const part of event.message?.content ?? []) {
            if (part.type === "text" && part.text) {
              out.push({ type: "text", text: part.text });
              finalText = part.text;
            } else if (part.type === "tool_use") {
              out.push({ type: "tool", id: part.id, name: part.name, input: part.input });
            }
          }
          break;
        case "user":
          for (const part of event.message?.content ?? []) {
            if (part.type === "tool_result") {
              out.push({
                type: "tool_result",
                id: part.tool_use_id,
                output: stringify(part.content),
                isError: Boolean(part.is_error),
              });
            }
          }
          break;
        case "result": {
          if (event.session_id) out.push({ type: "session", sessionId: event.session_id });
          out.push({
            type: "usage",
            inputTokens: event.usage?.input_tokens,
            outputTokens: event.usage?.output_tokens,
            costUsd: event.total_cost_usd,
          });
          if (event.is_error || (event.subtype && event.subtype !== "success")) {
            out.push({ type: "error", message: stringify(event.result) || `Claude Code ended with ${event.subtype}` });
          }
          out.push({ type: "done", text: typeof event.result === "string" ? event.result : finalText });
          break;
        }
      }
      return out;
    };
  },
};
