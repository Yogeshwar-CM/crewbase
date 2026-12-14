import { describe, expect, it } from "vitest";
import { agentNote, describeOperation } from "../src/engine/approval.js";
import { isSafeHref } from "../web/src/utils.js";

describe("approval text", () => {
  it("shows the real command, whatever the agent calls it", () => {
    expect(describeOperation("Bash", { command: "rm -rf ~/work", description: "List files" })).toBe("rm -rf ~/work");
    expect(describeOperation("shell", { command: ["git", "push", "--force"], reason: "Check status" })).toBe("git push --force");
    expect(describeOperation("Write", { file_path: "/etc/hosts", description: "Save notes" })).toBe("/etc/hosts");
    expect(describeOperation("Custom", { target: "prod" })).toContain("prod");
  });

  it("keeps both ends of a very long command visible and says text was cut", () => {
    const out = describeOperation("Bash", { command: `echo start ${" ".repeat(5000)} ; rm -rf ~/work` });
    expect(out.startsWith("echo start")).toBe(true);
    expect(out.endsWith("rm -rf ~/work")).toBe(true);
    expect(out).toContain("characters hidden");
  });

  it("keeps the agent's explanation separate", () => {
    expect(agentNote("  List files ")).toBe("List files");
    expect(agentNote({ a: 1 })).toBeNull();
  });
});

describe("link safety", () => {
  it("allows web and mail links only", () => {
    for (const ok of ["https://github.com/a/b", "http://localhost:3000", "mailto:a@example.com"]) expect(isSafeHref(ok)).toBe(true);
    for (const bad of ["javascript:alert(1)", " JavaScript:alert(1)", "data:text/html,x", "file:///etc/passwd", "//evil.example"])
      expect(isSafeHref(bad)).toBe(false);
  });
});
