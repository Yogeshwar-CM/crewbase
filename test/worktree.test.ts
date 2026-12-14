import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Crew } from "../src/engine/crew.js";
import { tempHome } from "./helpers.js";

function initGitRepo(dir: string): void {
  mkdirSync(dir, { recursive: true });
  const run = (args: string[]) =>
    execFileSync("git", args, { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
  run(["init"]);
  run(["config", "user.email", "test@example.com"]);
  run(["config", "user.name", "Test"]);
  writeFileSync(join(dir, "README.md"), "hello\n");
  run(["add", "README.md"]);
  run(["commit", "-m", "initial"]);
}

describe("per-thread git worktrees", () => {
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

  it("is off by default and creates an isolated worktree when requested", () => {
    const repoDir = join(env.paths.home, "repo");
    initGitRepo(repoDir);
    const bot = crew.createBot({ handle: "dev", job: "Codes", provider: "mock", workspace: repoDir });

    const normal = crew.createSession(bot.id, "Regular");
    expect(normal.worktreePath).toBeNull();
    expect(normal.worktreeBranch).toBeNull();

    const isolated = crew.createSession(bot.id, "Feature X", { worktree: true });
    expect(isolated.worktreePath).toBeTruthy();
    expect(isolated.worktreeBranch).toMatch(/^crewbase\/feature-x-/);
    expect(existsSync(isolated.worktreePath!)).toBe(true);
    expect(existsSync(join(isolated.worktreePath!, "README.md"))).toBe(true);

    // Clean & merged worktree is removed safely when the thread is deleted.
    const delRes = crew.deleteThread(isolated.id);
    expect(delRes.worktreeKept).toBeUndefined();
    expect(existsSync(isolated.worktreePath!)).toBe(false);
  });

  it("never deletes a worktree that has uncommitted changes", () => {
    const repoDir = join(env.paths.home, "repo-dirty");
    initGitRepo(repoDir);
    const bot = crew.createBot({ handle: "dev", job: "Codes", provider: "mock", workspace: repoDir });

    const isolated = crew.createSession(bot.id, "Dirty", { worktree: true });
    writeFileSync(join(isolated.worktreePath!, "uncommitted.txt"), "keep me");

    const delRes = crew.deleteThread(isolated.id);
    expect(delRes.worktreeKept).toMatch(/uncommitted/i);
    expect(existsSync(isolated.worktreePath!)).toBe(true);
    expect(existsSync(join(isolated.worktreePath!, "uncommitted.txt"))).toBe(true);
  });

  it("never deletes a worktree that has unmerged commits", () => {
    const repoDir = join(env.paths.home, "repo-unmerged");
    initGitRepo(repoDir);
    const bot = crew.createBot({ handle: "dev", job: "Codes", provider: "mock", workspace: repoDir });

    const isolated = crew.createSession(bot.id, "Unmerged", { worktree: true });
    const wt = isolated.worktreePath!;
    writeFileSync(join(wt, "feature.txt"), "work\n");
    execFileSync("git", ["add", "feature.txt"], { cwd: wt, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "wip feature"], { cwd: wt, stdio: "ignore" });

    const delRes = crew.deleteThread(isolated.id);
    expect(delRes.worktreeKept).toMatch(/unmerged/i);
    expect(existsSync(wt)).toBe(true);
  });
});
