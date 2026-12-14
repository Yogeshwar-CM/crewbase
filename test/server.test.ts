import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startServer, type StartedServer } from "../src/server/app.js";
import { tempHome, until } from "./helpers.js";

let env: ReturnType<typeof tempHome>;
let server: StartedServer;

beforeEach(async () => {
  env = tempHome();
  server = await startServer(env.paths, { port: 0 });
});

afterEach(async () => {
  await server.close();
  env.cleanup();
});

const api = (path: string, init: RequestInit = {}, token: string | null = server.token) =>
  fetch(`${server.url}/api${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(token ? { "x-crewbase-token": token } : {}), ...(init.headers ?? {}) },
  });

describe("security", () => {
  it("serves health without a token but nothing else", async () => {
    expect((await api("/health", {}, null)).status).toBe(200);
    expect((await api("/bots", {}, null)).status).toBe(401);
    expect((await api("/bots", {}, "wrong")).status).toBe(401);
    expect((await api("/bots")).status).toBe(200);
  });

  it("blocks cross-origin requests even with a valid token", async () => {
    const res = await api("/bots", { headers: { origin: "https://evil.example" } });
    expect(res.status).toBe(403);
  });

  it("never accepts the token from the URL", async () => {
    const res = await fetch(`${server.url}/api/events?token=${server.token}`);
    expect(res.status).toBe(401);
  });

  it("allows same-origin requests", async () => {
    const res = await api("/bots", { headers: { origin: server.url } });
    expect(res.status).toBe(200);
  });

  it("protects steer and approval endpoints with token and origin checks", async () => {
    expect((await api("/approvals", {}, null)).status).toBe(401);
    expect((await api("/approvals", {}, "wrong")).status).toBe(401);
    expect((await api("/approvals", { headers: { origin: "https://evil.example" } })).status).toBe(403);
    expect((await api("/approvals/fake", { method: "POST", body: JSON.stringify({ decision: "allow" }) }, null)).status).toBe(401);
    expect((await api("/runs/fake/steer", { method: "POST", body: JSON.stringify({ text: "hi" }) }, null)).status).toBe(401);
    expect((await api("/runs/fake/steer", { method: "POST", body: JSON.stringify({ text: "hi" }), headers: { origin: "https://evil.example" } })).status).toBe(403);
  });
});

describe("control endpoints", () => {
  it("steers an active run and resolves approvals over HTTP", async () => {
    const bot = await (await api("/bots", {
      method: "POST",
      body: JSON.stringify({ handle: "ctrl", job: "j", provider: "mock", permission: "workspace" }),
    })).json();
    const threads = await (await api("/threads")).json();
    const dm = threads.find((t: any) => t.kind === "dm" && t.botIds[0] === bot.id);

    // Steer over HTTP
    await api(`/threads/${dm.id}/messages`, { method: "POST", body: JSON.stringify({ text: "MOCK_SLOW" }) });
    const running = await until(() =>
      server.crew.store.listRuns({ threadId: dm.id }).find((r) => r.status === "running" && server.crew.canSteerRun(r.id)),
    );
    const steerRes = await api(`/runs/${running.id}/steer`, { method: "POST", body: JSON.stringify({ text: "http-steered" }) });
    expect(steerRes.status).toBe(200);
    await until(() => server.crew.store.getRun(running.id)?.status === "succeeded");

    // Approval over HTTP
    await api(`/threads/${dm.id}/messages`, { method: "POST", body: JSON.stringify({ text: "MOCK_APPROVAL" }) });
    const pending = await until(async () => {
      const list = await (await api(`/approvals?threadId=${dm.id}`)).json();
      return list[0];
    });
    const res = await api(`/approvals/${pending.id}`, {
      method: "POST",
      body: JSON.stringify({ decision: "allow" }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("allowed");
    await until(() => server.crew.store.listRuns({ threadId: dm.id }).filter((r) => r.status === "succeeded").length === 2);
  });
});

describe("api", () => {
  it("creates a bot, chats with it and exposes run events", async () => {
    const created = await api("/bots", {
      method: "POST",
      body: JSON.stringify({ handle: "scout", job: "Finds things", provider: "mock", emoji: "🛰️" }),
    });
    expect(created.status).toBe(201);
    const bot = await created.json();

    const threads = await (await api("/threads")).json();
    const dm = threads.find((t: any) => t.kind === "dm" && t.botIds[0] === bot.id);
    expect(dm).toBeDefined();

    const posted = await api(`/threads/${dm.id}/messages`, { method: "POST", body: JSON.stringify({ text: "MOCK_REPLY: found it" }) });
    expect(posted.status).toBe(201);

    await until(() => server.crew.store.listRuns({ threadId: dm.id }).find((r) => r.status === "succeeded"));
    const messages = await (await api(`/threads/${dm.id}/messages`)).json();
    expect(messages.at(-1).text).toBe("found it");

    const [run] = await (await api(`/threads/${dm.id}/runs`)).json();
    const detail = await (await api(`/runs/${run.id}`)).json();
    expect(detail.events.length).toBeGreaterThan(0);
  });

  it("creates and renames extra sessions with a bot", async () => {
    const bot = await (await api("/bots", { method: "POST", body: JSON.stringify({ handle: "sam", job: "j", provider: "mock" }) })).json();
    const res = await api("/threads", { method: "POST", body: JSON.stringify({ kind: "dm", botIds: [bot.id], name: "Retry middleware" }) });
    expect(res.status).toBe(201);
    const session = await res.json();
    expect(session).toMatchObject({ kind: "dm", name: "Retry middleware", botIds: [bot.id] });
    const renamed = await (await api(`/threads/${session.id}`, { method: "PATCH", body: JSON.stringify({ name: "API retries" }) })).json();
    expect(renamed.name).toBe("API retries");
    const sessions = (await (await api("/threads")).json()).filter((t: any) => t.kind === "dm" && t.botIds[0] === bot.id);
    expect(sessions).toHaveLength(2);
    await api(`/bots/${bot.id}`, { method: "DELETE" });
    expect((await (await api("/threads")).json()).filter((t: any) => t.botIds.includes(bot.id))).toHaveLength(0);
  });

  it("returns readable validation errors", async () => {
    const res = await api("/bots", { method: "POST", body: JSON.stringify({ handle: "Nope!", job: "", provider: "mock" }) });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Handle/);
    const bad = await api("/routines", { method: "POST", body: "not json" });
    expect(bad.status).toBe(400);
  });

  it("manages memory, skills and routines", async () => {
    const bot = await (await api("/bots", { method: "POST", body: JSON.stringify({ handle: "ivy", job: "Inbox", provider: "mock" }) })).json();
    await api(`/bots/${bot.id}/memory`, { method: "PUT", body: JSON.stringify({ text: "- likes short replies" }) });
    expect((await (await api(`/bots/${bot.id}/memory`)).json()).text).toBe("- likes short replies");

    const skill = await api("/skills/triage", { method: "PUT", body: JSON.stringify({ description: "Sort", body: "Sort it" }) });
    expect(skill.status).toBe(200);
    expect((await (await api("/skills")).json()).map((s: any) => s.name)).toContain("triage");

    const routine = await api("/routines", {
      method: "POST",
      body: JSON.stringify({ botId: bot.id, name: "Brief", schedule: "daily", prompt: "/daily-brief" }),
    });
    expect(routine.status).toBe(201);
    const r = await routine.json();
    expect(r.schedule).toBe("0 9 * * *");
    expect(r.nextRunAt).toBeTruthy();
  });

  it("streams bus events over SSE", async () => {
    const controller = new AbortController();
    const res = await fetch(`${server.url}/api/events`, { signal: controller.signal, headers: { "x-crewbase-token": server.token } });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const read = (async () => {
      while (!buffer.includes("bot.updated")) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value);
      }
    })();
    await until(() => buffer.includes("ready"));
    await api("/bots", { method: "POST", body: JSON.stringify({ handle: "sse", job: "j", provider: "mock" }) });
    await read;
    controller.abort();
    expect(buffer).toContain("bot.updated");
  });
});
