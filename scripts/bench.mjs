#!/usr/bin/env node
/**
 * Repeatable benchmark for crewbase engine latency, UI bundle size, and 2,000-message thread rendering.
 * Always uses temporary directories and ephemeral ports — never touches ~/.crewbase or port 4747.
 *
 * Usage:
 *   npm run build && node scripts/bench.mjs [--no-real] [--no-ui] [--json]
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { resolvePaths } from "../dist/core/paths.js";
import { Crew } from "../dist/engine/crew.js";
import { detectProviders } from "../dist/providers/index.js";
import { startServer } from "../dist/server/app.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const args = new Set(process.argv.slice(2));
const RUN_REAL = !args.has("--no-real");
const RUN_UI = !args.has("--no-ui");
const JSON_OUT = args.has("--json");

const CHROME_CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

function findChrome() {
  for (const p of CHROME_CANDIDATES) {
    try {
      statSync(p);
      return p;
    } catch {
      // continue
    }
  }
  return null;
}

function makeTemp(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return {
    dir,
    cleanup() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function benchProvider(providerId, prompts, permission = "read-only") {
  const tmp = makeTemp(`crewbase-bench-${providerId}-`);
  const workDir = join(tmp.dir, "ws");
  const paths = resolvePaths(join(tmp.dir, "home"));
  const crew = new Crew(paths, { runTimeoutMs: 60_000 });
  try {
    const bot = crew.createBot({
      handle: `bench-${providerId}`,
      job: "Answer concisely with the exact requested word.",
      provider: providerId,
      permission,
      workspace: workDir,
    });
    const dm = crew.store.findDm(bot.id);
    const turns = [];
    for (let i = 0; i < prompts.length; i++) {
      const started = performance.now();
      let firstEventMs = null;
      let firstTextMs = null;
      const off = crew.bus.on((ev) => {
        if (ev.type === "run.event") {
          const elapsed = Math.round(performance.now() - started);
          if (firstEventMs === null) firstEventMs = elapsed;
          if (firstTextMs === null && ev.event.type === "text") firstTextMs = elapsed;
        }
      });
      const { runs } = crew.postUserMessage(dm.id, prompts[i]);
      const [run] = await crew.settle(runs);
      off();
      const totalMs = Math.round(performance.now() - started);
      const msgs = crew.store.listMessages(dm.id);
      const reply = msgs.at(-1)?.text ?? "";
      turns.push({
        turn: i + 1,
        ok: run.status === "succeeded",
        status: run.status,
        error: run.error,
        sessionId: run.sessionId,
        firstEventMs,
        firstTextMs,
        totalMs,
        replyPreview: reply.slice(0, 40).replace(/\s+/g, " "),
      });
      if (run.status !== "succeeded") break;
    }
    const warmTurns = turns.slice(1).filter((t) => t.ok);
    const avgWarmFirstEventMs = warmTurns.length
      ? Math.round(warmTurns.reduce((s, t) => s + (t.firstEventMs ?? 0), 0) / warmTurns.length)
      : null;
    const avgWarmTotalMs = warmTurns.length
      ? Math.round(warmTurns.reduce((s, t) => s + t.totalMs, 0) / warmTurns.length)
      : null;
    return {
      provider: providerId,
      turns,
      msg1: turns[0] ? { firstEventMs: turns[0].firstEventMs, firstTextMs: turns[0].firstTextMs, totalMs: turns[0].totalMs } : null,
      msg2to3Avg: { firstEventMs: avgWarmFirstEventMs, totalMs: avgWarmTotalMs },
      sameSession: turns.length > 1 && turns.every((t) => t.sessionId && t.sessionId === turns[0].sessionId),
    };
  } finally {
    crew.close();
    tmp.cleanup();
  }
}

function benchBundle() {
  const assetsDir = join(ROOT, "dist", "web", "assets");
  const files = readdirSync(assetsDir);
  const jsFiles = [];
  const cssFiles = [];
  for (const name of files) {
    const buf = readFileSync(join(assetsDir, name));
    const entry = { name, bytes: buf.length, gzipBytes: gzipSync(buf).length };
    if (name.endsWith(".js")) jsFiles.push(entry);
    else if (name.endsWith(".css")) cssFiles.push(entry);
  }
  jsFiles.sort((a, b) => b.bytes - a.bytes);
  const indexChunk = jsFiles.find((f) => f.name.startsWith("index-")) ?? jsFiles[0] ?? null;
  return {
    entryJsBytes: indexChunk?.bytes ?? 0,
    entryJsGzipBytes: indexChunk?.gzipBytes ?? 0,
    totalJsBytes: jsFiles.reduce((s, f) => s + f.bytes, 0),
    totalJsGzipBytes: jsFiles.reduce((s, f) => s + f.gzipBytes, 0),
    jsChunkCount: jsFiles.length,
    totalCssBytes: cssFiles.reduce((s, f) => s + f.bytes, 0),
    chunks: jsFiles.map((f) => ({ name: f.name, kb: +(f.bytes / 1024).toFixed(2), gzipKb: +(f.gzipBytes / 1024).toFixed(2) })),
  };
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", () => resolve());
      this.ws.addEventListener("error", (e) => reject(e));
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJs(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
    }
    return res.result?.value;
  }
  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function benchLongThreadUi(messageCount = 2000) {
  const chromePath = findChrome();
  if (!chromePath) return { skipped: "Google Chrome not found" };

  const tmp = makeTemp("crewbase-bench-ui-");
  const paths = resolvePaths(join(tmp.dir, "home"));
  const profileDir = join(tmp.dir, "chrome-profile");
  const server = await startServer(paths, { port: 0 });

  // Seed 2,000 realistic messages in a single DM thread
  const bot = server.crew.createBot({
    handle: "benchbot",
    name: "BenchBot",
    job: "Long-thread UI benchmark bot",
    provider: "mock",
    workspace: join(tmp.dir, "ws"),
  });
  const dm = server.crew.store.findDm(bot.id);
  const baseTime = Date.now() - messageCount * 1000;
  const insertStmt = server.crew.store.db.prepare(
    "insert into messages (id, thread_id, role, bot_id, text, run_id, created_at) values (?, ?, ?, ?, ?, ?, ?)",
  );
  server.crew.store.db.exec("BEGIN");
  for (let i = 0; i < messageCount; i++) {
    const isUser = i % 2 === 0;
    const text = isUser
      ? `Message #${i + 1}: Can you check \`src/module-${i % 25}.ts\` and explain step ${i + 1}?`
      : `Reply #${i + 1}: Checked **module-${i % 25}.ts**. Summary:\n\n- Line ${i + 10}: ok\n- Latency looks stable\n${
          i % 10 === 1 ? "\n```ts\nexport const tick = " + i + ";\n```\n" : ""
        }`;
    insertStmt.run(
      `msg-${String(i).padStart(5, "0")}`,
      dm.id,
      isUser ? "user" : "bot",
      isUser ? null : bot.id,
      text,
      null,
      new Date(baseTime + i * 1000).toISOString(),
    );
  }
  server.crew.store.db.exec("COMMIT");

  // Proxy that lifts ?limit=200 -> ?limit=2000 so before/after both receive all 2,000 messages.
  const proxy = http.createServer((req, res) => {
    const targetUrl = (req.url || "/").replace(/limit=200\b/, `limit=${messageCount}`);
    const headers = { ...req.headers, host: `127.0.0.1:${server.port}` };
    if (headers.origin) headers.origin = `http://127.0.0.1:${server.port}`;
    const pReq = http.request(
      { hostname: "127.0.0.1", port: server.port, path: targetUrl, method: req.method, headers },
      (pRes) => {
        res.writeHead(pRes.statusCode || 500, pRes.headers);
        pRes.pipe(res);
      },
    );
    pReq.on("error", (err) => {
      res.writeHead(502);
      res.end(String(err));
    });
    req.pipe(pReq);
  });
  await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
  const proxyPort = proxy.address().port;

  let chrome = null;
  let cdp = null;
  try {
    chrome = spawn(
      chromePath,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--remote-debugging-port=0",
        `--user-data-dir=${profileDir}`,
        "--window-size=1440,900",
        "about:blank",
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = "";
      const timeout = setTimeout(() => reject(new Error("Chrome DevTools startup timeout")), 15_000);
      chrome.stderr.on("data", (d) => {
        buf += d.toString();
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timeout);
          resolve(m[1]);
        }
      });
      chrome.on("exit", (code) => {
        clearTimeout(timeout);
        reject(new Error(`Chrome exited early with code ${code}: ${buf.slice(-300)}`));
      });
    });

    const portMatch = wsUrl.match(/:(\d+)\//);
    const debugPort = Number(portMatch[1]);
    const targets = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((r) => r.json());
    const pageTarget = targets.find((t) => t.type === "page") ?? targets[0];
    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    const navStart = performance.now();
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${proxyPort}/#token=${server.token}` });

    // Wait until the last message (#2000) appears in the DOM
    await cdp.evalJs(`new Promise((resolve, reject) => {
      const deadline = Date.now() + 20000;
      const check = () => {
        if (document.body && document.body.innerText.includes("Reply #${messageCount}")) {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
          return;
        }
        if (Date.now() > deadline) return reject(new Error("Timed out waiting for thread render"));
        setTimeout(check, 25);
      };
      check();
    })`);
    const initialRenderMs = Math.round(performance.now() - navStart);

    const stats = await cdp.evalJs(`(() => {
      const domNodes = document.querySelectorAll("*").length;
      const textLen = document.body.innerText.length;
      const renderedRows = document.querySelectorAll("[data-message-role], .group.flex").length;
      return { domNodes, textLen, renderedRows };
    })()`);

    // Measure cost of 25 rapid streaming updates via real SSE message.updated events
    const streamMsg = server.crew.store.addMessage({
      threadId: dm.id,
      role: "bot",
      botId: bot.id,
      text: "Streaming start",
    });
    server.crew.bus.emit({ type: "message.created", message: streamMsg });
    await new Promise((r) => setTimeout(r, 150));

    // Start measuring frame times in the browser while pushing 25 updates
    const frameMeasurePromise = cdp.evalJs(`new Promise((resolve) => {
      const frames = [];
      let last = performance.now();
      const start = last;
      let running = true;
      function raf(now) {
        frames.push(now - last);
        last = now;
        if (now - start < 900 && running) requestAnimationFrame(raf);
        else resolve({
          frameCount: frames.length,
          maxFrameMs: Math.round(Math.max(...frames)),
          avgFrameMs: Math.round((frames.reduce((a, b) => a + b, 0) / Math.max(1, frames.length)) * 10) / 10,
        });
      }
      requestAnimationFrame(raf);
    })`);

    let acc = "Streaming start";
    for (let i = 0; i < 25; i++) {
      acc += ` token-${i} with **markdown** and \`code_${i}\``;
      const updated = server.crew.store.setMessageText(streamMsg.id, acc);
      if (updated) server.crew.bus.emit({ type: "message.updated", message: updated });
      await new Promise((r) => setTimeout(r, 25));
    }
    const streamFrames = await frameMeasurePromise;

    return {
      messageCount,
      initialRenderMs,
      domNodes: stats.domNodes,
      streamFrames,
    };
  } finally {
    cdp?.close();
    if (chrome && chrome.exitCode === null) {
      chrome.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 250));
      if (chrome.exitCode === null) chrome.kill("SIGKILL");
    }
    await new Promise((r) => proxy.close(r));
    await server.close();
    tmp.cleanup();
  }
}

async function main() {
  const results = {
    timestamp: new Date().toISOString(),
    node: process.version,
    bundle: benchBundle(),
    providers: {},
    longThreadUi: null,
  };

  results.providers.mock = await benchProvider(
    "mock",
    ["MOCK_REPLY: one", "MOCK_REPLY: two", "MOCK_REPLY: three"],
    "workspace",
  );

  if (RUN_REAL) {
    const detected = await detectProviders(false);
    const hasClaude = detected.find((p) => p.id === "claude")?.installed;
    const hasCodex = detected.find((p) => p.id === "codex")?.installed;
    if (hasClaude) {
      results.providers.claude = await benchProvider(
        "claude",
        ["Reply with only the single word: one", "Reply with only the single word: two", "Reply with only the single word: three"],
        "read-only",
      );
    }
    if (hasCodex) {
      results.providers.codex = await benchProvider(
        "codex",
        ["Reply with only the single word: one", "Reply with only the single word: two", "Reply with only the single word: three"],
        "read-only",
      );
    }
  }

  if (RUN_UI) {
    results.longThreadUi = await benchLongThreadUi(2000);
  }

  if (JSON_OUT) {
    console.log(JSON.stringify(results, null, 2));
    return;
  }

  console.log("=== crewbase benchmark ===");
  console.log(
    `UI Bundle: entry=${(results.bundle.entryJsBytes / 1024).toFixed(1)} KB (gzip ${(results.bundle.entryJsGzipBytes / 1024).toFixed(1)} KB), totalJS=${(results.bundle.totalJsBytes / 1024).toFixed(1)} KB across ${results.bundle.jsChunkCount} chunks`,
  );
  for (const [id, p] of Object.entries(results.providers)) {
    const m1 = p.msg1;
    const m23 = p.msg2to3Avg;
    console.log(
      `Provider ${id.padEnd(7)}: msg1 ttfe=${m1?.firstEventMs ?? "-"}ms total=${m1?.totalMs ?? "-"}ms | msg2-3 avg ttfe=${m23?.firstEventMs ?? "-"}ms total=${m23?.totalMs ?? "-"}ms | sameSession=${p.sameSession}`,
    );
    for (const t of p.turns) {
      console.log(
        `  turn ${t.turn}: ok=${t.ok} ttfe=${t.firstEventMs ?? "-"}ms text=${t.firstTextMs ?? "-"}ms total=${t.totalMs}ms reply="${t.replyPreview}"${t.error ? ` err="${t.error.slice(0, 80)}"` : ""}`,
      );
    }
  }
  if (results.longThreadUi) {
    const u = results.longThreadUi;
    if (u.skipped) console.log(`Long thread UI: skipped (${u.skipped})`);
    else {
      console.log(
        `Long thread UI (${u.messageCount} msgs): initialRender=${u.initialRenderMs}ms | domNodes=${u.domNodes} | streaming maxFrame=${u.streamFrames.maxFrameMs}ms avgFrame=${u.streamFrames.avgFrameMs}ms (${u.streamFrames.frameCount} frames)`,
      );
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
