#!/usr/bin/env node
// Starts Crewbase on a demo crew, opens its screens in headless Chrome and saves a
// picture of each, plus any console errors, to ./screens. No dependencies: it talks
// to Chrome over the DevTools protocol with Node's built-in WebSocket.
//
//   npm run build && node scripts/capture-screens.mjs [--chrome /path/to/chrome]
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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
  const env = { ...process.env, CREWBASE_HOME: home, CREWBASE_TOKEN: TOKEN };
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

async function say(port, threadId, text) {
  await api(port, `/api/threads/${threadId}/messages`, { method: "POST", body: JSON.stringify({ text }) });
  await sleep(300);
  await settle(port, threadId);
}

async function seed(port, home) {
  const bots = await api(port, "/api/bots");
  const threads = await api(port, "/api/threads");
  const byHandle = Object.fromEntries(bots.map((b) => [b.handle, b]));
  const dm = (h) => threads.find((t) => t.kind === "dm" && t.botIds.includes(byHandle[h].id));
  const launch = threads.find((t) => t.kind === "channel");

  await say(port, launch.id, "@atlas MOCK_REPLY: Plan for the launch page:\n\n1. Hero with the crew\n2. Pricing table\n3. FAQ\n\n@forge can you build it? @lens please review after.");
  await sleep(1500);
  await settle(port, launch.id);
  await say(port, dm("forge").id, "MOCK_REPLY: Done. I added `pricing.tsx` and wired it into the page:\n\n```tsx\nexport function Pricing() {\n  return <section className=\"pricing\">…</section>;\n}\n```\n\nTests pass locally.");
  await say(port, dm("forge").id, "Can you also run the e2e suite? MOCK_FAIL");
  await say(port, dm("atlas").id, "MOCK_REPLY: Here's the week:\n\n- **Mon:** finish pricing\n- **Tue:** review with @lens\n- **Wed:** ship the landing page");
  await say(port, dm("lens").id, "MOCK_REPLY: Reviewed the pricing diff. Two notes: the yearly toggle doesn't update the totals, and there's no test for the empty plan list.");
  for (let i = 0; i < 4; i++) await say(port, dm("lens").id, `MOCK_REPLY: Check ${i + 1} done.`);

  // Files for the Library page, in a bot's workspace.
  const ws = byHandle.forge.workspace;
  mkdirSync(join(ws, "src", "pages"), { recursive: true });
  mkdirSync(join(ws, "docs"), { recursive: true });
  writeFileSync(join(ws, "src", "pages", "pricing.tsx"), "export function Pricing() { return null; }\n");
  writeFileSync(join(ws, "docs", "launch-plan.md"), "# Launch plan\n\n1. Hero\n2. Pricing\n3. FAQ\n");
  writeFileSync(join(ws, "prices.csv"), "plan,monthly,yearly\nsolo,0,0\nteam,12,120\n");
  if (existsSync("docs/screenshot.png")) copyFileSync("docs/screenshot.png", join(ws, "docs", "dashboard.png"));

  try {
    await api(port, "/api/routines", {
      method: "POST",
      body: JSON.stringify({ botId: byHandle.atlas.id, name: "Morning standup", schedule: "0 9 * * 1-5", prompt: "Summarise what the crew did yesterday and what's blocked." }),
    });
  } catch (e) {
    note(`routine seed failed: ${e.message}`);
  }
  return { byHandle, launch, dm };
}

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

// ---- Scenes ----------------------------------------------------------------

async function main() {
  note(`chrome: ${CHROME}`);
  const freshHome = mkdtempSync(join(tmpdir(), "crewbase-fresh-"));
  const demoHome = mkdtempSync(join(tmpdir(), "crewbase-demo-"));
  const fresh = startServer({ demo: false, port: 4791, home: freshHome });
  const demo = startServer({ demo: true, port: 4792, home: demoHome });
  const kids = [fresh, demo];
  try {
    await waitFor(() => api(4791, "/api/bots"), 30000, "fresh server");
    await waitFor(() => api(4792, "/api/bots"), 30000, "demo server");
    await seed(4792, demoHome);

    const cdp = await launchChrome(1440, 900);
    const page = makePage(cdp);
    await page.size(1440, 900);

    // First run, on an empty crew.
    page.setScene("first-run");
    await page.goto(`http://127.0.0.1:4791/#token=${TOKEN}`);
    await page.shot("01-first-run-agent");
    await page.click("Try the demo agent");
    await page.shot("02-first-run-folder");
    await page.click("Use its own folder");
    await page.shot("03-first-run-job");

    // The demo crew, in each theme that matters.
    for (const theme of ["graphite", "paper"]) {
      page.setScene(`chat-${theme}`);
      await page.goto(`http://127.0.0.1:4792/#token=${TOKEN}`);
      await page.evaluate(`localStorage.setItem('crewbase.theme', '${theme}'); localStorage.setItem('crewbase.lastSeenVersion', '0.4.0'); true`);
      await page.goto(`http://127.0.0.1:4792/`);
      await page.click("launch");
      await page.shot(`10-channel-${theme}`);
      await page.click("Forge");
      await page.shot(`11-dm-failed-run-${theme}`);
      await page.click("Atlas");
      await page.shot(`12-dm-${theme}`);
    }

    page.setScene("palette");
    await page.click("launch");
    await page.key("k", { ctrl: true });
    await page.type("pricing");
    await sleep(800);
    await page.shot("20-search-palette");
    await page.key("Escape");

    for (const [label, name] of [
      ["Usage", "30-usage"],
      ["Library", "31-library"],
      ["Routines", "32-routines"],
      ["Skills", "33-skills"],
      ["Settings", "34-settings"],
    ]) {
      page.setScene(name);
      await page.click(label);
      await sleep(900);
      await page.shot(name);
    }

    page.setScene("bot-settings");
    await page.click("launch");
    await page.click("Atlas settings");
    await page.shot("35-bot-settings-drawer");
    await page.key("Escape");

    // What's new, as if the user just moved up from 0.3.0.
    page.setScene("whats-new");
    await page.evaluate(`localStorage.setItem('crewbase.lastSeenVersion', '0.3.0'); true`);
    await page.goto(`http://127.0.0.1:4792/`);
    await sleep(2500);
    await page.shot("40-whats-new");
    await page.key("Escape");

    // Narrow, phone-sized.
    page.setScene("narrow");
    await page.size(390, 844, true);
    await page.goto(`http://127.0.0.1:4792/`);
    await page.shot("50-narrow-home");
    await page.click("Open sidebar");
    await page.shot("51-narrow-sidebar");

    // Wide.
    page.setScene("wide");
    await page.size(1920, 1080);
    await page.goto(`http://127.0.0.1:4792/`);
    await page.click("launch");
    await page.shot("52-wide-channel");

    cdp.close();
    writeFileSync(join(OUT, "errors.txt"), page.errors.length ? page.errors.join("\n") + "\n" : "none\n");
    note(`${page.errors.length} console errors or missed clicks (see errors.txt)`);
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
