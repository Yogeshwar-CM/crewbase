import type { CrewEvent } from "../core/types.js";
import { inlineSystemPrompt, parseJsonLine, stringify, type Provider } from "./types.js";

export const opencode: Provider = {
  id: "opencode",
  label: "opencode",
  binary: "opencode",
  installHint: "npm i -g opencode-ai, then run `opencode auth login`",
  versionArgs: ["--version"],

  command(spec) {
    const args = ["run", "--format", "json"];
    if (spec.sessionId) args.push("-s", spec.sessionId);
    if (spec.model) args.push("-m", spec.model);
    args.push(inlineSystemPrompt(spec));
    return { cmd: "opencode", args };
  },

  createParser() {
    let sessionSent = false;
    let input = 0;
    let output = 0;
    let cost = 0;
    return (line) => {
      const event = parseJsonLine(line);
      if (!event) return [];
      const out: CrewEvent[] = [];
      if (!sessionSent && event.sessionID) {
        sessionSent = true;
        out.push({ type: "session", sessionId: event.sessionID });
      }
      const part = event.part ?? {};
      switch (event.type) {
        case "text":
          if (part.text) {
            out.push({ type: "text", text: part.text });
          }
          break;
        case "tool_use":
          out.push({ type: "tool", id: part.callID ?? part.id, name: part.tool, input: part.state?.input });
          if (part.state?.status === "completed" || part.state?.status === "error") {
            out.push({
              type: "tool_result",
              id: part.callID ?? part.id,
              output: stringify(part.state?.output ?? part.state?.error),
              isError: part.state?.status === "error",
            });
          }
          break;
        case "step_finish":
          input += part.tokens?.input ?? 0;
          output += part.tokens?.output ?? 0;
          cost += part.cost ?? 0;
          out.push({ type: "usage", inputTokens: input, outputTokens: output, costUsd: cost });
          break;
        case "error":
          out.push({ type: "error", message: event.error?.message ?? stringify(event.error) });
          break;
      }
      return out;
    };
  },
};
