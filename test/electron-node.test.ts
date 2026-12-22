import { afterEach, describe, expect, it } from "vitest";
import { spawnDetached } from "../src/engine/process.js";

function output(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawnDetached(cmd, args, { cwd: process.cwd(), stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    child.stdout!.on("data", (d) => (out += d));
    child.on("error", reject);
    child.on("close", () => resolve(out.trim()));
  });
}

describe("desktop: demo agent under Electron", () => {
  afterEach(() => {
    delete (process.versions as Record<string, string | undefined>).electron;
  });

  it("runs our own scripts as plain Node when the host is Electron", async () => {
    const script = "process.stdout.write(String(process.env.ELECTRON_RUN_AS_NODE))";
    expect(await output(process.execPath, ["-e", script])).toBe("undefined");
    Object.defineProperty(process.versions, "electron", { value: "45.0.0", configurable: true, enumerable: true });
    expect(await output(process.execPath, ["-e", script])).toBe("1");
  });
});
