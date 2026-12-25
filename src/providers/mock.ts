import { parseJsonLine, type Command, type Provider } from "./types.js";
import { MOCK_SCRIPT_JS } from "./mock-script.js";

/**
 * A fake agent CLI used by `crewbase demo` and the test suite. It runs the
 * current Node binary with an inline script that streams JSON lines, so the
 * whole pipeline (spawn, parse, persist, stream) is exercised for real.
 *
 * Reply rules, so demos can show bots handing work to each other:
 * - "MOCK_REPLY: <text>" in the prompt → reply exactly <text>
 * - "MOCK_HANDOFF: <handle>" → reply mentioning @<handle> (bot-to-bot hand-off)
 * - "MOCK_FAIL" → exit with an error
 * - "MOCK_LIMIT" → fail with a usage-limit error, unless the model is "spare"
 * - "MOCK_SLOW" → take 5 seconds (for cancel tests)
 * - otherwise a short acknowledgement that quotes the request
 */
const SCRIPT = String.raw`
const prompt = process.argv[process.argv.length - 1];
const session = process.env.CREWBASE_MOCK_SESSION || ("mock-" + Math.random().toString(36).slice(2, 10));
const out = (e) => process.stdout.write(JSON.stringify(e) + "\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
${MOCK_SCRIPT_JS}
(async () => {
  out({ type: "session", session_id: session });
  if (prompt.includes("MOCK_LIMIT") && process.env.CREWBASE_MOCK_MODEL !== "spare") {
    process.stderr.write("You've hit your usage limit. It resets at 5pm.\n");
    process.exit(1);
  }
  if (prompt.includes("MOCK_FAIL")) {
    process.stderr.write("mock agent failed on purpose\n");
    process.exit(3);
  }
  if (prompt.includes("MOCK_SLOW")) await sleep(5000);
  const lastRequest = (prompt.split("## Request").pop() || prompt).trim();
  const entry = pickMockEntry(prompt, lastRequest);
  if (entry) {
    await playMockEntry(entry, prompt, { out, sleep, approve: async () => "allow" });
    return;
  }
  const scripted = lastRequest.match(/MOCK_REPLY:\s*([\s\S]+)$/);
  const handoff = lastRequest.match(/MOCK_HANDOFF:\s*([a-z0-9-]+)/);
  out({ type: "tool", id: "t1", name: "read_memory", input: { file: "MEMORY.md" } });
  await sleep(150);
  out({ type: "tool_result", id: "t1", output: "ok", is_error: false });
  const reply = scripted ? scripted[1].trim() : handoff ? "Plan is ready. @" + handoff[1] + ", over to you." : "Got it. Here is my take on: " + lastRequest.split("\n").pop().replace(/@/g, "").slice(0, 200);
  for (const word of reply.split(/(\s+)/)) {
    out({ type: "text", text: word });
    await sleep(15);
  }
  out({ type: "result", text: reply, input_tokens: prompt.length, output_tokens: reply.length });
})();
`;

export const mock: Provider = {
  id: "mock",
  label: "Mock (demo)",
  binary: process.execPath,
  installHint: "built in",
  versionArgs: ["--version"],

  command(spec): Command {
    const env: Record<string, string> = spec.sessionId ? { CREWBASE_MOCK_SESSION: spec.sessionId } : {};
    if (spec.model) env.CREWBASE_MOCK_MODEL = spec.model;
    const who = spec.systemPrompt?.match(/\(@([a-z0-9_-]+)\)/i)?.[1];
    if (who) env.CREWBASE_MOCK_BOT = who.toLowerCase();
    return {
      cmd: process.execPath,
      args: ["-e", SCRIPT, spec.prompt],
      env,
    };
  },

  createParser() {
    return (line) => {
      const e = parseJsonLine(line);
      if (!e) return [];
      switch (e.type) {
        case "session":
          return [{ type: "session", sessionId: e.session_id }];
        case "text":
          return [{ type: "text", text: e.text }];
        case "tool":
          return [{ type: "tool", id: e.id, name: e.name, input: e.input }];
        case "tool_result":
          return [{ type: "tool_result", id: e.id, output: e.output, isError: e.is_error }];
        case "result":
          return [
            { type: "usage", inputTokens: e.input_tokens, outputTokens: e.output_tokens, costUsd: 0 },
            { type: "done", text: e.text },
          ];
        default:
          return [];
      }
    };
  },
};
