#!/usr/bin/env node
// Starts Crewbase on a demo crew, opens its screens in headless Chrome and saves a
// picture of each, plus any console errors, to ./screens. No dependencies: it talks
// to Chrome over the DevTools protocol with Node's built-in WebSocket.
//
//   npm run build && node scripts/capture-pro.mjs [--chrome /path/to/chrome]
//
// The channel scenes use scripts/demo/demo-day.json, a scripted day for the demo agent.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OUT = join(process.cwd(), "screens");
mkdirSync(OUT, { recursive: true });
const TOKEN = "screens-token-0123456789abcdef";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const argChrome = process.argv.indexOf("--chrome");
const CHROME =
  (argChrome > 0 && process.argv[argChrome + 1]) ||
  process.env.CHROME_PATH ||
  "google-chrome";

const log = [];
const note = (s) => {
  console.log(s);
  log.push(s);
};

// ---- Crewbase servers ------------------------------------------------------

function startServer({ demo, port, home }) {
  const env = { ...process.env, CREWBASE_HOME: home, CREWBASE_TOKEN: TOKEN, CREWBASE_MOCK_SCRIPT: join(process.cwd(), "scripts/demo/demo-day.json") };
  delete env.CI; // let the update check run, so "What's new" can be shown
  const args = ["dist/cli/index.js", demo ? "demo" : "start", "--no-open", "--port", String(port)];
  const child = spawn(process.execPath, args, { env, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (d) => process.stdout.write(`[server ${port}] ${d}`));
  child.stderr.on("data", (d) => process.stderr.write(`[server ${port}] ${d}`));
  return child;
}

async function api(port, path, init = {}) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    ...init,
    headers: { "x-crewbase-token": TOKEN, "content-type": "application/json", ...(init.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} -> ${res.status} ${await res.text()}`);
  return res.json();
}

async function waitFor(fn, ms = 20000, what = "condition") {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {
      /* not yet */
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

async function settle(port, threadId) {
  await waitFor(async () => {
    const runs = await api(port, `/api/threads/${threadId}/runs`);
    return runs.every((r) => r.status !== "queued" && r.status !== "running");
  }, 30000, `runs in ${threadId}`);
}

async function post(port, threadId, text) {
  await api(port, `/api/threads/${threadId}/messages`, { method: "POST", body: JSON.stringify({ text }) });
}

async function say(port, threadId, text) {
  await post(port, threadId, text);
  await quiet(port, threadId);
}

async function quiet(port, threadId) {
  await sleep(400);
  // Hand-offs start new runs a moment after a reply lands, so wait for a quiet spell.
  for (let calm = 0; calm < 3; ) {
    await settle(port, threadId);
    await sleep(500);
    const runs = await api(port, `/api/threads/${threadId}/runs`);
    calm = runs.every((r) => r.status !== "queued" && r.status !== "running") ? calm + 1 : 0;
  }
}


async function seed(port) {
  const threads = await api(port, "/api/threads");
  const bots = await api(port, "/api/bots");
  const byHandle = Object.fromEntries(bots.map((b) => [b.handle, b]));
  const launch = threads.find((t) => t.kind === "channel");
  await say(port, launch.id, "@atlas the pricing page has to ship on Friday. Can you split it up?");
  const ws = byHandle.forge.workspace;
  mkdirSync(join(ws, "src", "pages"), { recursive: true });
  writeFileSync(join(ws, "src", "pages", "pricing.tsx"), "export function Pricing() { return null; }\n");
  return { launch, byHandle };
}

const LIVE =
  "@forge can you add Stripe checkout to the Pro plan? @lens please check the FAQ links. @atlas can you update the launch checklist?";


// ---- Chrome over the DevTools protocol --------------------------------------

async function launchChrome(width, height) {
  const profile = mkdtempSync(join(tmpdir(), "crewbase-chrome-"));
  const chrome = spawn(
    CHROME,
    ["--headless=new", "--remote-debugging-port=9333", `--user-data-dir=${profile}`, `--window-size=${width},${height}`, "--no-first-run", "--hide-scrollbars", "--force-color-profile=srgb", "about:blank"],
    { stdio: "ignore" },
  );
  const target = await waitFor(async () => {
    const list = await (await fetch("http://127.0.0.1:9333/json/list")).json();
    return list.find((t) => t.type === "page");
  }, 20000, "chrome");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) rej(new Error(m.error.message));
      else res(m.result);
    } else listeners.forEach((l) => l(m));
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const i = ++id;
      pending.set(i, { res, rej });
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  await send("Page.enable");
  await send("Runtime.enable");
  return { send, on: (f) => listeners.push(f), close: () => (ws.close(), chrome.kill()) };
}

function makePage(cdp) {
  let scene = "start";
  const errors = [];
  cdp.on((m) => {
    if (m.method === "Runtime.exceptionThrown") {
      const d = m.params.exceptionDetails;
      errors.push(`[${scene}] exception: ${d.exception?.description ?? d.text}`);
    }
    if (m.method === "Runtime.consoleAPICalled" && (m.params.type === "error" || m.params.type === "warning")) {
      errors.push(`[${scene}] console.${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description ?? "").join(" ")}`);
    }
  });
  const evaluate = async (expr) => {
    const r = await cdp.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const page = {
    errors,
    setScene: (s) => (scene = s),
    evaluate,
    async size(width, height, mobile = false) {
      await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
    },
    async goto(url) {
      await cdp.send("Page.navigate", { url });
      await sleep(400);
      await waitFor(() => evaluate("document.readyState === 'complete'"), 20000, "page load");
      await sleep(1200);
    },
    async click(text, within = "body") {
      const ok = await evaluate(`(() => {
        const want = ${JSON.stringify(text)};
        const root = document.querySelector(${JSON.stringify(within)}) || document.body;
        const els = [...root.querySelectorAll('button, a, [role=button], [role=option], [role=tab], [role=radio], [role=menuitem]')]
          .filter((e) => e.getClientRects().length && !e.disabled);
        const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();
        const hit = els.find((e) => norm(e.getAttribute('aria-label')) === want || norm(e.textContent) === want)
          || els.find((e) => norm(e.textContent).startsWith(want) || norm(e.getAttribute('title')) === want);
        if (!hit) return false;
        hit.scrollIntoView({ block: 'center' });
        hit.click();
        return true;
      })()`);
      if (!ok) errors.push(`[${scene}] couldn't find "${text}" to click`);
      await sleep(600);
      return ok;
    },
    async key(key, { ctrl = false, shift = false } = {}) {
      const code = key.length === 1 ? `Key${key.toUpperCase()}` : key;
      const modifiers = (ctrl ? 2 : 0) | (shift ? 8 : 0);
      const vk = key.length === 1 ? key.toUpperCase().charCodeAt(0) : key === "Escape" ? 27 : 13;
      await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, modifiers, windowsVirtualKeyCode: vk });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, modifiers, windowsVirtualKeyCode: vk });
      await sleep(500);
    },
    async type(text) {
      await cdp.send("Input.insertText", { text });
      await sleep(700);
    },
    async shot(name) {
      await sleep(500);
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
      writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, "base64"));
      note(`saved ${name}.png`);
    },
  };
  return page;
}


// Turns the screencast frames into an MP4, holding each frame for as long as it was on screen.
function encodeClip(dir, count) {
  if (count < 2) return;
  const lines = [];
  for (let i = 1; i <= count; i++) {
    const n = String(i).padStart(5, "0");
    const t = Number(readFileSync(join(dir, `f${n}.t`), "utf8"));
    const next = i < count ? Number(readFileSync(join(dir, `f${String(i + 1).padStart(5, "0")}.t`), "utf8")) : t + 1.5;
    lines.push(`file 'f${n}.jpg'`, `duration ${Math.max(0.016, next - t).toFixed(3)}`);
  }
  lines.push(`file 'f${String(count).padStart(5, "0")}.jpg'`);
  writeFileSync(join(dir, "list.txt"), lines.join("\n") + "\n");
  const r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(dir, "list.txt"),
    "-vf", "fps=30,scale=1440:-2,format=yuv420p", "-c:v", "libx264", "-crf", "20", "-movflags", "+faststart", join(OUT, "pro-clip.mp4")]);
  note(r.status === 0 ? "saved pro-clip.mp4" : `ffmpeg failed: ${r.stderr}`);
  if (r.status === 0) rmSync(dir, { recursive: true, force: true });
}

async function main() {
  note(`chrome: ${CHROME}`);
  const homes = ["graphite", "paper"].map((t) => [t, mkdtempSync(join(tmpdir(), `crewbase-${t}-`))]);
  const kids = homes.map(([, home], i) => startServer({ demo: true, port: 4792 + i, home }));
  try {
    const seeded = {};
    for (const [i, [theme]] of homes.entries()) {
      await waitFor(() => api(4792 + i, "/api/bots"), 30000, `${theme} server`);
    }
    await Promise.all(homes.map(async ([theme], i) => (seeded[theme] = await seed(4792 + i))));

    const cdp = await launchChrome(1440, 900);
    const page = makePage(cdp);
    const frames = join(OUT, "frames");
    mkdirSync(frames, { recursive: true });
    let frameNo = 0;
    let recording = false;
    cdp.on((m) => {
      if (m.method !== "Page.screencastFrame") return;
      void cdp.send("Page.screencastFrameAck", { sessionId: m.params.sessionId }).catch(() => {});
      if (!recording) return;
      writeFileSync(join(frames, `f${String(++frameNo).padStart(5, "0")}.jpg`), Buffer.from(m.params.data, "base64"));
      writeFileSync(join(frames, `f${String(frameNo).padStart(5, "0")}.t`), String(m.params.metadata.timestamp));
    });

    for (const [i, [theme]] of homes.entries()) {
      const port = 4792 + i;
      const { launch } = seeded[theme];
      page.setScene(`channel-${theme}`);
      await page.size(1440, 900, false);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
      await page.goto(`http://127.0.0.1:${port}/#token=${TOKEN}`);
      await page.evaluate(`localStorage.setItem('crewbase.theme', '${theme}'); localStorage.setItem('crewbase.lastSeenVersion', '9.9.9'); true`);
      await page.goto(`http://127.0.0.1:${port}/`);
      await page.click("launch");
      await sleep(800);
      await page.shot(`pro-channel-settled-${theme}`);

      const filmed = theme === "graphite";
      if (filmed) {
        await cdp.send("Page.startScreencast", { format: "jpeg", quality: 82, maxWidth: 1440, maxHeight: 900, everyNthFrame: 1 });
        recording = true;
        await sleep(1200);
      }
      await post(port, launch.id, LIVE);
      await sleep(4300);
      await page.shot(`pro-channel-working-${theme}`);
      await sleep(1500);
      await page.click("Allow once");
      await sleep(1800);
      await page.shot(`pro-channel-after-approval-${theme}`);
      await quiet(port, launch.id);
      await sleep(1500);
      await page.shot(`pro-channel-done-${theme}`);
      if (filmed) {
        recording = false;
        await cdp.send("Page.stopScreencast");
      }
    }

    // Narrow window and the DM view, graphite.
    page.setScene("dm");
    await page.goto(`http://127.0.0.1:4792/`);
    await page.click("Forge");
    await sleep(800);
    await page.shot("pro-dm-forge-graphite");

    cdp.close();
    writeFileSync(join(OUT, "errors.txt"), page.errors.length ? page.errors.join("\n") + "\n" : "none\n");
    note(`${page.errors.length} console errors or missed clicks (see errors.txt)`);
    note(`${frameNo} clip frames`);
    encodeClip(frames, frameNo);
  } finally {
    for (const k of kids) k.kill();
    writeFileSync(join(OUT, "log.txt"), log.join("\n") + "\n");
  }
}

main().catch((e) => {
  console.error(e);
  writeFileSync(join(OUT, "log.txt"), log.concat(`FAILED: ${e.stack}`).join("\n") + "\n");
  process.exit(1);
});
