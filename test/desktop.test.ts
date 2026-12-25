import { afterEach, describe, expect, it } from "vitest";
import { startServer, type StartedServer } from "../src/server/app.js";
import { tempHome } from "./helpers.js";

describe("desktop: preferred port", () => {
  const servers: StartedServer[] = [];
  const homes: Array<ReturnType<typeof tempHome>> = [];
  afterEach(async () => {
    for (const s of servers.splice(0)) await s.close();
    for (const h of homes.splice(0)) h.cleanup();
  });

  it("rejects with EADDRINUSE when the port is taken, so the app can try the next one", async () => {
    const a = tempHome();
    const b = tempHome();
    homes.push(a, b);
    const first = await startServer(a.paths, { port: 0 });
    servers.push(first);
    const err = await startServer(b.paths, { port: first.port }).catch((e) => e as NodeJS.ErrnoException);
    expect(err?.code).toBe("EADDRINUSE");
    // The failed attempt released its database, so the same home can start cleanly right after.
    const retry = await startServer(b.paths, { port: 0 });
    servers.push(retry);
    expect(retry.port).toBeGreaterThan(0);
  });
});
