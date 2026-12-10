import type { CrewEvent } from "../core/types.js";
import { inlineSystemPrompt, parseJsonLine, stringify, type Provider } from "./types.js";

const PERMISSION_ARGS = {
  "read-only": ["--approval-mode", "plan"],
  workspace: ["--approval-mode", "auto_edit"],
  full: ["--yolo"],
} as const;

export const gemini: Provider = {
  id: "gemini",
  label: "Gemini CLI",
  binary: "gemini",
  installHint: "npm i -g @google/gemini-cli, then run `gemini` once to log in",
  versionArgs: ["--version"],

  command(spec) {
    const args = ["-p", inlineSystemPrompt(spec), "-o", "stream-json", "--skip-trust"];
    if (spec.sessionId) args.push("--resume", spec.sessionId);
    if (spec.model) args.push("-m", spec.model);
    for (const dir of spec.extraDirs) args.push("--include-directories", dir);
    args.push(...PERMISSION_ARGS[spec.permission]);
    return { cmd: "gemini", args };
  },

  createParser() {
    let buffer = "";
    let deltaMode = false;
    return (line) => {
      const event = parseJsonLine(line);
      if (!event) return [];
      const out: CrewEvent[] = [];
      switch (event.type) {
        case "init":
          if (event.session_id) out.push({ type: "session", sessionId: event.session_id });
          break;
        case "message":
          if (event.role === "assistant" && event.content) {
            const text = stringify(event.content);
            if (event.delta) {
              deltaMode = true;
              buffer += text;
            } else {
              buffer = text;
            }
            out.push({ type: "text", text });
          }
          break;
        case "tool_use":
          if (deltaMode && buffer) buffer += "\n\n";
          out.push({ type: "tool", id: event.tool_id ?? event.tool_name, name: event.tool_name, input: event.parameters });
          break;
        case "tool_result":
          out.push({
            type: "tool_result",
            id: event.tool_id,
            output: stringify(event.output ?? event.error?.message),
            isError: event.status === "error",
          });
          break;
        case "error":
          // Warnings (e.g. a retried rate limit) don't stop the run; only real errors fail it.
          if (event.severity === "warning") break;
          out.push({ type: "error", message: event.message ?? stringify(event.error) ?? "Gemini error" });
          break;
        case "result":
          out.push({
            type: "usage",
            inputTokens: event.stats?.input_tokens,
            outputTokens: event.stats?.output_tokens,
          });
          if (event.status === "error") out.push({ type: "error", message: event.error?.message ?? "Gemini run failed" });
          out.push({ type: "done", text: buffer.trim() });
          break;
      }
      return out;
    };
  },
};
