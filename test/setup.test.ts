import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Crew } from "../src/engine/crew.js";
import { authStatus, classifyFailure } from "../src/providers/setup.js";
import { tempHome } from "./helpers.js";

describe("failure kinds", () => {
  it("tells sign-in problems, limits and missing CLIs apart", () => {
    expect(classifyFailure("Invalid API key · Please run /login")).toBe("auth");
    expect(classifyFailure("Error: Not logged in. Please run `codex login`.")).toBe("auth");
    expect(classifyFailure("OAuth token has expired")).toBe("auth");
    expect(classifyFailure("API Error: 401 {\"type\":\"authentication_error\"}")).toBe("auth");
    expect(classifyFailure("You've hit your session limit · resets 5pm")).toBe("limit");
    expect(classifyFailure("429 Too Many Requests")).toBe("limit");
    expect(classifyFailure("Claude Code CLI not found. npm i -g @anthropic-ai/claude-code")).toBe("missing");
    expect(classifyFailure("TypeError: cannot read properties of undefined (at x.js:401:2)")).toBe("other");
    expect(classifyFailure(null)).toBe("other");
  });
});

describe("sign-in status", () => {
  let env: ReturnType<typeof tempHome>;
  beforeEach(() => (env = tempHome()));
  afterEach(() => env.cleanup());

  it("reads only whether a login exists, from files or API-key env vars", () => {
    const home = env.paths.home;
    expect(authStatus("codex", { home, env: {} })).toBe("signed-out");
    mkdirSync(join(home, ".codex"), { recursive: true });
    writeFileSync(join(home, ".codex", "auth.json"), "{}");
    expect(authStatus("codex", { home, env: {} })).toBe("signed-in");

    expect(authStatus("gemini", { home, env: {} })).toBe("signed-out");
    expect(authStatus("gemini", { home, env: { GEMINI_API_KEY: "x" } })).toBe("signed-in");

    expect(authStatus("claude", { home, env: {}, platform: "linux" })).toBe("signed-out");
    expect(authStatus("claude", { home, env: {}, platform: "darwin" })).toBe("unknown");
    expect(authStatus("claude", { home, env: { ANTHROPIC_API_KEY: "x" }, platform: "darwin" })).toBe("signed-in");
    expect(authStatus("mock")).toBe("signed-in");
  });
});

describe("retry", () => {
  let env: ReturnType<typeof tempHome>;
  let crew: Crew;
  beforeEach(() => {
    env = tempHome();
    crew = new Crew(env.paths);
  });
  afterEach(() => {
    crew.close();
    env.cleanup();
  });

  it("answers the same message again with a new run", async () => {
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const dm = crew.store.findDm(scout.id)!;
    const [first] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_REPLY: again please").runs);
    const { run, done } = crew.retryRun(first.id);
    expect(run.id).not.toBe(first.id);
    expect(run.status).toBe("queued");
    expect((await done).status).toBe("succeeded");
    const replies = crew.store.listMessages(dm.id).filter((m) => m.role === "bot").map((m) => m.text);
    expect(replies).toEqual(["again please", "again please"]);
    expect(crew.store.listMessages(dm.id).filter((m) => m.role === "user")).toHaveLength(1);
  });

  it("refuses a run that's still going, and labels failures", async () => {
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const dm = crew.store.findDm(scout.id)!;
    const { runs } = crew.postUserMessage(dm.id, "MOCK_SLOW");
    const running = crew.store.listRuns({ threadId: dm.id })[0];
    expect(() => crew.retryRun(running.id)).toThrow(/still going/);
    crew.cancelRun(running.id);
    await crew.settle(runs);

    const [failed] = await crew.settle(crew.postUserMessage(dm.id, "MOCK_FAIL").runs);
    expect(failed.errorKind).toBe("other");
    const labelled = crew.store.updateRun(failed.id, { error: "Not logged in · Please run /login" })!;
    expect(labelled.errorKind).toBe("auth");
    expect(crew.store.getRun(failed.id)!.errorKind).toBe("auth");
  });
});

describe("workspace paths", () => {
  it("expands ~ and rejects relative folders", async () => {
    const { workspacePath, UserError } = await import("../src/engine/crew.js");
    const { homedir } = await import("node:os");
    const { join } = await import("node:path");
    expect(workspacePath("~")).toBe(homedir());
    expect(workspacePath("~/code/app")).toBe(join(homedir(), "code", "app"));
    expect(workspacePath("/tmp/x/../y")).toBe("/tmp/y");
    expect(() => workspacePath("code/app")).toThrow();
    let err: unknown;
    try {
      workspacePath("~user/app");
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(UserError);
  });
});
