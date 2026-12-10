import { describe, expect, it } from "vitest";
import { startRun } from "../src/engine/runner.js";
import { mock } from "../src/providers/mock.js";
import type { Provider, RunSpec } from "../src/providers/types.js";
import { tempHome } from "./helpers.js";

// The CLI starts a background process that inherits stdout, prints its reply and exits.
const SCRIPT = String.raw`
const { spawn } = require("node:child_process");
const bg = spawn(process.execPath, ["-e", "setTimeout(() => {}, 20000)"], { stdio: "inherit" });
process.stdout.write(JSON.stringify({ type: "result", text: "pid:" + bg.pid }) + "\n");
process.exit(0);
`;

const leaky: Provider = { ...mock, command: () => ({ cmd: process.execPath, args: ["-e", SCRIPT] }) };

describe("runner", () => {
  it("finishes when the CLI exits even if a background child keeps stdout open", async () => {
    const env = tempHome();
    const spec: RunSpec = { prompt: "hi", systemPrompt: "", cwd: env.paths.home, model: null, permission: "workspace", sessionId: null, extraDirs: [] };
    const started = Date.now();
    const result = await startRun(leaky, spec, { timeoutMs: 15_000 }).done;
    expect(result.ok).toBe(true);
    expect(Date.now() - started).toBeLessThan(8000);
    const pid = Number(result.text.replace("pid:", ""));
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // already gone
    }
    env.cleanup();
  });
});
