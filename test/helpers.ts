import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolvePaths, type Paths } from "../src/core/paths.js";

export function tempHome(): { paths: Paths; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "crewbase-test-"));
  return { paths: resolvePaths(dir), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

export async function until<T>(fn: () => T | undefined | false | Promise<T | undefined | false>, timeoutMs = 10_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - start > timeoutMs) throw new Error("timed out waiting for condition");
    await new Promise((r) => setTimeout(r, 25));
  }
}
