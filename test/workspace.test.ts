import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolvePaths } from "../src/core/paths.js";
import { startServer } from "../src/server/app.js";

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  while (cleanups.length) {
    await cleanups.pop()!();
  }
});

describe("workspace and terminal APIs", () => {
  it("lists files, reads content, blocks path traversal, and reports git diff", async () => {
    const home = mkdtempSync(join(tmpdir(), "crewbase-ws-home-"));
    const repo = mkdtempSync(join(tmpdir(), "crewbase-ws-repo-"));
    cleanups.push(() => rmSync(home, { recursive: true, force: true }));
    cleanups.push(() => rmSync(repo, { recursive: true, force: true }));

    execFileSync("git", ["init", "-b", "main"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "test@crewbase.dev"], { cwd: repo });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: repo });

    mkdirSync(join(repo, "src"));
    writeFileSync(join(repo, "src", "app.ts"), "export const v = 1;\n");
    execFileSync("git", ["add", "."], { cwd: repo });
    execFileSync("git", ["commit", "-m", "init"], { cwd: repo });

    // Modify tracked file and add an untracked file
    writeFileSync(join(repo, "src", "app.ts"), "export const v = 2;\nexport const ok = true;\n");
    writeFileSync(join(repo, "notes.md"), "# Notes\nhello\n");

    const srv = await startServer(resolvePaths(home), { port: 0 });
    cleanups.push(() => srv.close());
    const headers = { "x-crewbase-token": srv.token };

    // List root files
    const listRes = await fetch(`${srv.url}/api/workspace/files?cwd=${encodeURIComponent(repo)}`, { headers });
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as { entries: { name: string; kind: string }[] };
    expect(listData.entries.map((e) => `${e.kind}:${e.name}`)).toEqual(["dir:src", "file:notes.md"]);

    // Read file
    const fileRes = await fetch(
      `${srv.url}/api/workspace/file?cwd=${encodeURIComponent(repo)}&path=${encodeURIComponent("src/app.ts")}`,
      { headers },
    );
    expect(fileRes.status).toBe(200);
    const fileData = (await fileRes.json()) as { language: string; content: string; binary: boolean };
    expect(fileData.language).toBe("typescript");
    expect(fileData.binary).toBe(false);
    expect(fileData.content).toContain("export const ok = true;");

    // Block path traversal
    const badRes = await fetch(
      `${srv.url}/api/workspace/file?cwd=${encodeURIComponent(repo)}&path=${encodeURIComponent("../etc/passwd")}`,
      { headers },
    );
    expect(badRes.status).toBe(400);

    // Git diff summary
    const diffRes = await fetch(`${srv.url}/api/workspace/diff?cwd=${encodeURIComponent(repo)}`, { headers });
    expect(diffRes.status).toBe(200);
    const diffData = (await diffRes.json()) as {
      isGitRepo: boolean;
      branch: string;
      files: { path: string; status: string; additions: number; deletions: number }[];
    };
    expect(diffData.isGitRepo).toBe(true);
    expect(diffData.branch).toBe("main");
    expect(diffData.files.map((f) => `${f.status}:${f.path}`).sort()).toEqual([
      "modified:src/app.ts",
      "untracked:notes.md",
    ]);

    // Git file diff for tracked & untracked
    const fileDiffRes = await fetch(
      `${srv.url}/api/workspace/diff?cwd=${encodeURIComponent(repo)}&file=${encodeURIComponent("src/app.ts")}`,
      { headers },
    );
    const fileDiff = (await fileDiffRes.json()) as { diff: string };
    expect(fileDiff.diff).toContain("-export const v = 1;");
    expect(fileDiff.diff).toContain("+export const v = 2;");

    const untrackedDiffRes = await fetch(
      `${srv.url}/api/workspace/diff?cwd=${encodeURIComponent(repo)}&file=${encodeURIComponent("notes.md")}`,
      { headers },
    );
    const untrackedDiff = (await untrackedDiffRes.json()) as { diff: string };
    expect(untrackedDiff.diff).toContain("+# Notes");
  });

  it("creates a terminal session, runs commands, and persists cd", async () => {
    const home = mkdtempSync(join(tmpdir(), "crewbase-term-home-"));
    const dir = mkdtempSync(join(tmpdir(), "crewbase-term-cwd-"));
    mkdirSync(join(dir, "sub"));
    cleanups.push(() => rmSync(home, { recursive: true, force: true }));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));

    const srv = await startServer(resolvePaths(home), { port: 0 });
    cleanups.push(() => srv.close());
    const headers = { "x-crewbase-token": srv.token, "content-type": "application/json" };

    const createRes = await fetch(`${srv.url}/api/terminals`, {
      method: "POST",
      headers,
      body: JSON.stringify({ cwd: dir }),
    });
    expect(createRes.status).toBe(201);
    const term = (await createRes.json()) as { id: string; cwd: string };

    // Change directory via pure cd
    const cdRes = await fetch(`${srv.url}/api/terminals/${term.id}/exec`, {
      method: "POST",
      headers,
      body: JSON.stringify({ command: "cd sub" }),
    });
    expect(cdRes.status).toBe(200);
    const afterCd = (await cdRes.json()) as { cwd: string };
    expect(afterCd.cwd.endsWith("/sub")).toBe(true);

    // Run echo command and wait for exit
    await fetch(`${srv.url}/api/terminals/${term.id}/exec`, {
      method: "POST",
      headers,
      body: JSON.stringify({ command: "echo hello-crewbase" }),
    });

    let snap: { running: boolean; chunks: { kind: string; text: string }[] } | undefined;
    for (let i = 0; i < 40; i++) {
      const r = await fetch(`${srv.url}/api/terminals/${term.id}`, { headers });
      snap = (await r.json()) as { running: boolean; chunks: { kind: string; text: string }[] };
      if (!snap.running) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(snap?.running).toBe(false);
    expect(snap?.chunks.map((c) => c.text).join("")).toContain("hello-crewbase");
  });
});
