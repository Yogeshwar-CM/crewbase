import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve, type ServerType } from "@hono/node-server";
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import type { Paths } from "../core/paths.js";
import { Crew, NotFound, UserError, type CrewOptions } from "../engine/crew.js";
import { listLibrary, mimeOf, resolveLibraryFile, type LibraryKind } from "../engine/library.js";
import { readMemory, writeMemory } from "../engine/memory.js";
import { usageSummary } from "../engine/usage.js";
import { Scheduler } from "../engine/scheduler.js";
import { SKILL_NAME } from "../engine/skills.js";
import { botHome } from "../core/paths.js";
import { detectProviders } from "../providers/index.js";
import { createTelegramApi, TelegramBridge } from "../bridges/telegram.js";
import { loadTelegramConfig, updateTelegramFile } from "../bridges/telegram-config.js";
import { TerminalManager } from "./terminal.js";
import {
  getGitDiffSummary,
  getGitFileDiff,
  getPullRequestDetail,
  listPullRequests,
  listWorkspaceFiles,
  readWorkspaceFile,
  searchWorkspaceFileNames,
} from "./workspace.js";

export { VERSION } from "../core/version.js";
import { VERSION } from "../core/version.js";
import { isVersion, UpdateChecker } from "../core/updates.js";

const MIN_TOKEN = 16;

export function loadToken(paths: Paths): string {
  const fromEnv = process.env.CREWBASE_TOKEN?.trim();
  if (fromEnv) {
    if (fromEnv.length < MIN_TOKEN) throw new Error(`CREWBASE_TOKEN must be at least ${MIN_TOKEN} characters`);
    return fromEnv;
  }
  if (existsSync(paths.token)) {
    const saved = readFileSync(paths.token, "utf8").trim();
    if (saved.length >= MIN_TOKEN) {
      try {
        chmodSync(paths.token, 0o600);
      } catch {
        // best effort on filesystems without POSIX modes
      }
      return saved;
    }
  }
  const token = randomBytes(24).toString("hex");
  writeFileSync(paths.token, token, { mode: 0o600 });
  try {
    chmodSync(paths.token, 0o600);
  } catch {
    // best effort on filesystems without POSIX modes
  }
  return token;
}

function safeEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function webRoot(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const candidate of [join(here, "..", "web"), join(here, "..", "..", "dist", "web")]) {
    if (existsSync(join(candidate, "index.html"))) return candidate;
  }
  return null;
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export interface AppOptions extends CrewOptions {
  /** Extra origins allowed to call the API (the Vite dev server). */
  allowOrigins?: string[];
}

export function createApp(paths: Paths, token: string, options: AppOptions = {}) {
  if (token.length < MIN_TOKEN) throw new Error("crewbase token is too short");
  const crew = new Crew(paths, options);
  const scheduler = new Scheduler(crew);
  const terminals = new TerminalManager();
  scheduler.start();
  const app = new Hono();

  // Block DNS-rebinding and cross-site requests: only local Host headers, only same-origin (or allowed) Origins.
  app.use("*", async (c, next) => {
    const host = (c.req.header("host") ?? "").replace(/:\d+$/, "");
    if (host && !LOCAL_HOSTS.has(host)) return c.json({ error: "crewbase only answers on localhost" }, 403);
    const origin = c.req.header("origin");
    if (origin) {
      let ok = false;
      try {
        const url = new URL(origin);
        ok = LOCAL_HOSTS.has(url.hostname) && (url.host === c.req.header("host") || (options.allowOrigins ?? []).includes(origin));
      } catch {
        ok = false;
      }
      if (!ok) return c.json({ error: "cross-origin request blocked" }, 403);
    }
    await next();
  });

  app.get("/api/health", (c) => c.json({ ok: true, version: VERSION }));


  app.use("/api/*", async (c, next) => {
    // Token only in a header: never in URLs, where it would leak into logs and history.
    const given = c.req.header("x-crewbase-token") ?? "";
    if (!safeEqual(given, token)) return c.json({ error: "missing or wrong crewbase token" }, 401);
    await next();
  });

  app.onError((err, c) => {
    if (err instanceof UserError) return c.json({ error: err.message }, 400);
    if (err instanceof NotFound) return c.json({ error: err.message }, 404);
    if (err instanceof SyntaxError) return c.json({ error: "Body must be JSON" }, 400);
    console.error(err);
    return c.json({ error: "internal error" }, 500);
  });

  const body = async (c: Context): Promise<Record<string, any>> => {
    const data = await c.req.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new UserError("Body must be a JSON object");
    return data;
  };

  const updates = new UpdateChecker(VERSION);
  app.get("/api/update", async (c) => c.json(await updates.get(c.req.query("force") === "1")));
  app.get("/api/update/notes", async (c) => {
    const version = c.req.query("version") ?? "";
    if (!isVersion(version)) throw new UserError("version must look like 1.2.3");
    const notes = await updates.notesFor(version);
    if (!notes) throw new NotFound(`No release notes for ${version}`);
    return c.json(notes);
  });

  app.get("/api/providers", async (c) => c.json(await detectProviders()));

  // bots
  app.get("/api/bots", (c) => c.json(crew.store.listBots()));
  app.post("/api/bots", async (c) => c.json(crew.createBot((await body(c)) as any), 201));
  app.get("/api/bots/:id", (c) => c.json(crew.requireBot(c.req.param("id"))));
  app.patch("/api/bots/:id", async (c) => c.json(crew.updateBot(crew.requireBot(c.req.param("id")).id, await body(c))));
  app.delete("/api/bots/:id", (c) => {
    const bot = crew.requireBot(c.req.param("id"));
    for (const r of crew.store.listRoutines().filter((r) => r.botId === bot.id)) scheduler.delete(r.id);
    crew.deleteBot(bot.id);
    return c.json({ ok: true });
  });
  app.get("/api/bots/:id/memory", (c) => {
    const bot = crew.requireBot(c.req.param("id"));
    return c.json({ path: crew.memoryPath(bot), text: readMemory(botHome(paths, bot.handle)) });
  });
  app.put("/api/bots/:id/memory", async (c) => {
    const bot = crew.requireBot(c.req.param("id"));
    const { text } = await body(c);
    if (typeof text !== "string") throw new UserError("text must be a string");
    writeMemory(botHome(paths, bot.handle), text);
    return c.json({ ok: true });
  });
  app.get("/api/bots/:id/runs", (c) => c.json(crew.store.listRuns({ botId: crew.requireBot(c.req.param("id")).id })));

  // threads
  app.get("/api/threads", (c) => c.json(crew.store.listThreads()));
  app.post("/api/threads", async (c) => {
    const { name, botIds, kind, worktree } = await body(c);
    if (!Array.isArray(botIds)) throw new UserError("botIds must be an array");
    if (kind === "dm") {
      if (botIds.length !== 1) throw new UserError("A session has exactly one bot");
      return c.json(
        crew.createSession(String(botIds[0]), typeof name === "string" ? name : undefined, {
          worktree: worktree === true,
        }),
        201,
      );
    }
    return c.json(crew.createChannel(String(name ?? ""), botIds), 201);
  });
  app.patch("/api/threads/:id", async (c) => {
    const thread = crew.requireThread(c.req.param("id"));
    const { botIds, name } = await body(c);
    const patch: { botIds?: string[]; name?: string } = {};
    if (Array.isArray(botIds)) patch.botIds = botIds.map((b: string) => crew.requireBot(b).id);
    if (typeof name === "string" && name.trim()) patch.name = name.trim();
    const updated = crew.store.updateThread(thread.id, patch)!;
    crew.bus.emit({ type: "thread.updated", thread: updated });
    return c.json(updated);
  });
  app.delete("/api/threads/:id", (c) => {
    const thread = crew.requireThread(c.req.param("id"));
    if (thread.kind === "dm") {
      const sessions = crew.store.listThreads().filter((t) => t.kind === "dm" && t.botIds[0] === thread.botIds[0]);
      if (sessions.length <= 1) throw new UserError("This is the bot's last session; delete the bot instead.");
    }
    const res = crew.deleteThread(thread.id);
    return c.json({ ok: true, ...res });
  });
  app.get("/api/threads/:id/messages", (c) => {
    const thread = crew.requireThread(c.req.param("id"));
    return c.json(crew.store.listMessages(thread.id, Number(c.req.query("limit") ?? 200)));
  });
  app.get("/api/threads/:id/runs", (c) => {
    const runs = crew.store.listRuns({ threadId: crew.requireThread(c.req.param("id")).id });
    return c.json(runs.map((r) => (r.status === "running" ? { ...r, canSteer: crew.canSteerRun(r.id) } : r)));
  });
  app.post("/api/threads/:id/messages", async (c) => {
    const { text } = await body(c);
    if (typeof text !== "string") throw new UserError("text must be a string");
    const { message, runs } = crew.postUserMessage(c.req.param("id"), text);
    runs.forEach((r) => r.catch((e) => console.error("run failed", e)));
    return c.json({ message }, 201);
  });
  app.post("/api/threads/:id/reset", (c) => {
    crew.resetThread(c.req.param("id"));
    return c.json({ ok: true });
  });

  app.get("/api/search", (c) => c.json(crew.store.searchMessages(c.req.query("q") ?? "", Number(c.req.query("limit") ?? 30) || 30)));

  // Everything else ⌘K can find: routines (name and prompt) and files in bot folders (by name).
  app.get("/api/search/more", (c) => {
    const q = (c.req.query("q") ?? "").trim();
    if (q.length < 2) return c.json({ routines: [], files: [] });
    const lower = q.toLowerCase();
    const routines = scheduler
      .list()
      .filter((r) => r.name.toLowerCase().includes(lower) || r.prompt.toLowerCase().includes(lower))
      .slice(0, 10);
    const bots = crew.store.listBots();
    const files = searchWorkspaceFileNames(
      bots.map((b) => ({ root: b.workspace, botId: b.id, botName: b.name })),
      q,
      { limit: 15 },
    );
    return c.json({ routines, files });
  });

  // runs
  app.get("/api/runs/:id", (c) => {
    const run = crew.store.getRun(c.req.param("id"));
    if (!run) throw new NotFound("No such run");
    return c.json({
      ...run,
      ...(run.status === "running" ? { canSteer: crew.canSteerRun(run.id) } : {}),
      events: crew.store.listRunEvents(run.id),
    });
  });
  app.post("/api/runs/:id/cancel", (c) => c.json({ ok: crew.cancelRun(c.req.param("id")) }));
  app.post("/api/runs/:id/retry", (c) => {
    const { run, done } = crew.retryRun(c.req.param("id"));
    done.catch((e) => console.error("run failed", e));
    return c.json({ run }, 201);
  });
  app.post("/api/runs/:id/steer", async (c) => {
    const { text } = await body(c);
    if (typeof text !== "string") throw new UserError("text must be a string");
    const result = await crew.steerRun(c.req.param("id"), text);
    if (!result.steered) {
      return c.json({ ok: false, steered: false, error: "Run is not steerable right now" }, 409);
    }
    return c.json({ ok: true, steered: true, message: result.message });
  });

  // approvals (pending tool/command approval prompts)
  app.get("/api/approvals", (c) => {
    const threadId = c.req.query("threadId") || undefined;
    return c.json(crew.listApprovals(threadId));
  });
  app.post("/api/approvals/:id", async (c) => {
    const { decision } = await body(c);
    if (decision !== "allow" && decision !== "deny") {
      throw new UserError('decision must be "allow" or "deny"');
    }
    const approval = crew.resolveApproval(c.req.param("id"), decision);
    return c.json(approval);
  });

  // routines
  app.get("/api/routines", (c) => c.json(scheduler.list()));
  app.post("/api/routines", async (c) => c.json(scheduler.create((await body(c)) as any), 201));
  app.patch("/api/routines/:id", async (c) => c.json(scheduler.update(c.req.param("id"), await body(c))));
  app.delete("/api/routines/:id", (c) => {
    scheduler.delete(c.req.param("id"));
    return c.json({ ok: true });
  });
  app.post("/api/routines/:id/run", (c) => {
    crew.runRoutine(c.req.param("id")).catch((e) => console.error("routine failed", e));
    return c.json({ ok: true }, 202);
  });

  // skills
  app.get("/api/skills", (c) => c.json(crew.skills.list()));
  app.get("/api/skills/:name", (c) => {
    const skill = crew.skills.get(c.req.param("name"));
    if (!skill) throw new NotFound("No such skill");
    return c.json(skill);
  });
  app.put("/api/skills/:name", async (c) => {
    const name = c.req.param("name");
    if (!SKILL_NAME.test(name)) throw new UserError("Skill names use lowercase letters, digits and dashes.");
    const { description, body: text } = await body(c);
    if (typeof text !== "string" || !text.trim()) throw new UserError("Skill body is required");
    return c.json(crew.skills.save({ name, description: String(description ?? ""), body: text }));
  });
  app.delete("/api/skills/:name", (c) => {
    crew.skills.delete(c.req.param("name"));
    return c.json({ ok: true });
  });

  // live events
  app.get("/api/events", (c) =>
    streamSSE(c, async (stream) => {
      const queue: string[] = [];
      let wake: (() => void) | null = null;
      const off = crew.bus.on((event) => {
        queue.push(JSON.stringify(event));
        wake?.();
      });
      stream.onAbort(() => {
        off();
        wake?.();
      });
      await stream.writeSSE({ event: "ready", data: "{}" });
      while (!stream.aborted) {
        if (queue.length === 0) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          await Promise.race([
            new Promise<void>((r) => (wake = r)),
            new Promise<void>((r) => (timer = setTimeout(r, 15000))),
          ]);
          clearTimeout(timer);
          wake = null;
          if (queue.length === 0 && !stream.aborted) await stream.writeSSE({ event: "ping", data: "{}" });
          continue;
        }
        const data = queue.shift()!;
        await stream.writeSSE({ event: "crew", data });
      }
      off();
    }),
  );

  // --- Mission control: usage, library, schedule ---
  app.get("/api/usage", (c) =>
    c.json(
      usageSummary(crew.store, {
        days: Number(c.req.query("days") ?? 30) || 30,
        offsetMinutes: Number(c.req.query("offset") ?? 0) || 0,
      }),
    ),
  );

  const LIBRARY_KINDS = new Set(["image", "document", "code", "spreadsheet", "media", "other"]);
  app.get("/api/library", (c) => {
    const kind = c.req.query("kind");
    if (kind && !LIBRARY_KINDS.has(kind)) throw new UserError("Unknown file kind.");
    return c.json(
      listLibrary(crew.store, {
        botId: c.req.query("bot") || undefined,
        kind: (kind as LibraryKind) || undefined,
        q: c.req.query("q") || undefined,
        limit: Number(c.req.query("limit") ?? 500) || 500,
      }),
    );
  });

  app.get("/api/library/raw", (c) => {
    const bot = crew.requireBot(c.req.query("bot") ?? "");
    const file = resolveLibraryFile(bot, c.req.query("path") ?? "");
    if (!file) throw new NotFound("That file isn't in the bot's workspace.");
    const stat = statSync(file);
    if (stat.size > 50 * 1024 * 1024) throw new UserError("That file is over 50 MB; open it from the Files pane instead.");
    return new Response(readFileSync(file) as unknown as BodyInit, {
      headers: {
        "content-type": mimeOf(file),
        "content-length": String(stat.size),
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox",
        "cache-control": "no-store",
      },
    });
  });

  app.get("/api/schedule", (c) => {
    const from = new Date(c.req.query("from") ?? "");
    const to = new Date(c.req.query("to") ?? "");
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw new UserError("Give `from` and `to` as ISO dates.");
    return c.json(scheduler.schedule(from, to));
  });

  // --- Workspace inspection (files, git diff, GitHub PRs) ---
  app.get("/api/workspace/files", (c) => {
    const cwd = c.req.query("cwd") ?? "";
    const path = c.req.query("path") ?? "";
    return c.json(listWorkspaceFiles(cwd, path));
  });

  app.get("/api/workspace/file", (c) => {
    const cwd = c.req.query("cwd") ?? "";
    const path = c.req.query("path") ?? "";
    return c.json(readWorkspaceFile(cwd, path));
  });

  app.get("/api/workspace/diff", async (c) => {
    const cwd = c.req.query("cwd") ?? "";
    const file = c.req.query("file");
    const staged = c.req.query("staged") === "1";
    if (file !== undefined) {
      return c.json(await getGitFileDiff(cwd, file || undefined, staged));
    }
    return c.json(await getGitDiffSummary(cwd));
  });

  app.get("/api/workspace/prs", async (c) => {
    const cwd = c.req.query("cwd") ?? "";
    const state = (c.req.query("state") ?? "open") as "open" | "closed" | "merged" | "all";
    return c.json(await listPullRequests(cwd, state));
  });

  app.get("/api/workspace/prs/:number", async (c) => {
    const cwd = c.req.query("cwd") ?? "";
    const num = Number.parseInt(c.req.param("number"), 10);
    return c.json(await getPullRequestDetail(cwd, num));
  });

  // --- Integrated terminals ---
  app.post("/api/terminals", async (c) => {
    const b = await body(c).catch(() => ({} as Record<string, any>));
    return c.json(terminals.create(b.cwd), 201);
  });

  app.get("/api/terminals/:id", (c) => {
    const snap = terminals.get(c.req.param("id"));
    if (!snap) throw new NotFound("Terminal session not found");
    return c.json(snap);
  });

  app.post("/api/terminals/:id/exec", async (c) => {
    const b = await body(c);
    if (typeof b.command !== "string") throw new UserError("command must be a string");
    return c.json(terminals.exec(c.req.param("id"), b.command));
  });

  app.post("/api/terminals/:id/input", async (c) => {
    const b = await body(c);
    if (typeof b.data !== "string") throw new UserError("data must be a string");
    terminals.sendInput(c.req.param("id"), b.data);
    return c.json({ ok: true });
  });

  app.post("/api/terminals/:id/interrupt", (c) => {
    terminals.interrupt(c.req.param("id"));
    return c.json({ ok: true });
  });

  app.post("/api/terminals/:id/clear", (c) => {
    terminals.clear(c.req.param("id"));
    return c.json({ ok: true });
  });

  app.delete("/api/terminals/:id", (c) => {
    terminals.close(c.req.param("id"));
    return c.json({ ok: true });
  });

  app.get("/api/terminals/:id/stream", (c) => {
    const id = c.req.param("id");
    if (!terminals.get(id)) throw new NotFound("Terminal session not found");
    return streamSSE(c, async (stream) => {
      const queue: string[] = [];
      let wake: (() => void) | null = null;
      const off = terminals.subscribe(id, (ev) => {
        queue.push(JSON.stringify(ev));
        wake?.();
      });
      stream.onAbort(() => {
        off();
        wake?.();
      });
      await stream.writeSSE({ event: "ready", data: "{}" });
      while (!stream.aborted) {
        if (queue.length === 0) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          await Promise.race([
            new Promise<void>((r) => (wake = r)),
            new Promise<void>((r) => (timer = setTimeout(r, 15000))),
          ]);
          clearTimeout(timer);
          wake = null;
          if (queue.length === 0 && !stream.aborted) await stream.writeSSE({ event: "ping", data: "{}" });
          continue;
        }
        const data = queue.shift()!;
        await stream.writeSSE({ event: "term", data });
      }
      off();
    });
  });

  const root = webRoot();
  if (root) {
    const MIME: Record<string, string> = {
      ".html": "text/html; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".ico": "image/x-icon",
      ".json": "application/json; charset=utf-8",
      ".woff2": "font/woff2",
      ".map": "application/json; charset=utf-8",
    };
    const indexHtml = () => readFileSync(join(root, "index.html"), "utf8");
    app.get("*", (c) => {
      const reqPath = c.req.path.replace(/^\/+/, "");
      if (reqPath && !reqPath.includes("..")) {
        const candidate = join(root, reqPath);
        if (existsSync(candidate)) {
          const ext = candidate.slice(candidate.lastIndexOf(".")).toLowerCase();
          const type = MIME[ext];
          if (type) {
            return c.body(readFileSync(candidate), 200, { "content-type": type });
          }
        }
      }
      return c.html(indexHtml());
    });
  } else {
    app.get("/", (c) =>
      c.text("crewbase API is running. The web UI isn't built: run `npm run build` (or `npm run dev:web` in development)."),
    );
  }

  return { app, crew, scheduler, terminals };
}

export interface StartedServer {
  url: string;
  port: number;
  token: string;
  crew: Crew;
  scheduler: Scheduler;
  /** The Telegram bridge, when `crewbase telegram setup` has been run. */
  telegram: TelegramBridge | null;
  close(): Promise<void>;
}

export async function startServer(
  paths: Paths,
  opts: AppOptions & { port?: number; telegram?: boolean } = {},
): Promise<StartedServer> {
  const token = loadToken(paths);
  const { app, crew, scheduler, terminals } = createApp(paths, token, opts);
  const port = opts.port ?? 4747;
  let server: ServerType;
  try {
    server = await new Promise((resolve, reject) => {
      const s = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, () => resolve(s));
      s.on("error", reject);
    });
  } catch (e) {
    // The port was taken: undo createApp, or its scheduler would fire routines from a server nobody can reach.
    terminals.closeAll();
    scheduler.stop();
    crew.close();
    throw e;
  }
  // Only once the port is ours: CLI commands and a second `crewbase start` open the same DB while a server may be running.
  crew.store.failOrphanedRuns();
  let telegram: TelegramBridge | null = null;
  let telegramConfig: ReturnType<typeof loadTelegramConfig> = null;
  try {
    telegramConfig = opts.telegram === false ? null : loadTelegramConfig(paths);
  } catch (e) {
    // A broken telegram.json shouldn't keep the dashboard from starting.
    console.error(`  [telegram] ${(e as Error).message} The Telegram bridge is off.`);
  }
  if (telegramConfig) {
    telegram = new TelegramBridge(crew, {
      api: createTelegramApi(telegramConfig.token),
      allowedUserIds: telegramConfig.allowedUserIds,
      links: telegramConfig.links,
      onLinksChanged: (links) => updateTelegramFile(paths, { links }),
    });
    telegram.start();
  }
  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  return {
    url: `http://127.0.0.1:${actualPort}`,
    port: actualPort,
    token,
    crew,
    scheduler,
    telegram,
    close: async () => {
      await telegram?.stop();
      await new Promise<void>((resolve) => {
        terminals.closeAll();
        scheduler.stop();
        crew.close();
        server.close(() => resolve());
        (server as any).closeAllConnections?.();
      });
    },
  };
}
