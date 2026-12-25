// Drives the prototype in headless Chrome: stills of each moment, a screencast, frame timing.
// node drive.mjs <page.html> <outdir>   (no dependencies; Node 22 WebSocket + DevTools protocol)
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const PAGE = "file://" + resolve(process.argv[2]);
const OUT = resolve(process.argv[3] || "out");
mkdirSync(join(OUT, "frames"), { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const note = (s) => { console.log(s); log.push(s); };

const chrome = spawn(process.env.CHROME_PATH || "google-chrome", ["--headless=new", "--remote-debugging-port=9334", `--user-data-dir=${mkdtempSync(join(tmpdir(), "proto-"))}`, "--window-size=1440,900", "--hide-scrollbars", "--force-color-profile=srgb", "--allow-file-access-from-files", "about:blank"], { stdio: "ignore" });
let ws;
for (let i = 0; i < 50 && !ws; i++) {
  try { const list = await (await fetch("http://127.0.0.1:9334/json")).json(); const t = list.find((x) => x.type === "page"); if (t) ws = new WebSocket(t.webSocketDebuggerUrl); } catch { await sleep(200); }
}
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pending = new Map(); const errors = []; let frameN = 0, recording = false;
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === "Runtime.exceptionThrown") errors.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push("console: " + m.params.args.map((a) => a.value ?? a.description).join(" "));
  if (m.method === "Page.screencastFrame") {
    if (recording) writeFileSync(join(OUT, "frames", `f${String(frameN++).padStart(5, "0")}.jpg`), Buffer.from(m.params.data, "base64"));
    send("Page.screencastFrameAck", { sessionId: m.params.sessionId });
  }
});
const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) errors.push("eval: " + expr.slice(0, 60) + " → " + r.result.exceptionDetails.exception?.description); return r.result?.result?.value; };
const size = (w, h, mobile = false) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
const shot = async (name) => { await sleep(350); const r = await send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(OUT, name + ".png"), Buffer.from(r.result.data, "base64")); note("shot " + name); };
const key = (k, shift = false) => js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, shiftKey: ${shift}, bubbles: true })), true`);
const waitFor = async (expr, ms = 60000, what = expr) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(expr)) return true; await sleep(150); } note("TIMEOUT waiting for " + what); return false; };
const go = async (url) => { await send("Page.navigate", { url }); await sleep(1200); };
const fps = async (ms = 3000) => js(`new Promise((res) => { let n = 0, worst = 0, last = performance.now(); const t0 = last; const f = (t) => { n++; worst = Math.max(worst, t - last); last = t; if (t - t0 < ${ms}) requestAnimationFrame(f); else res({ fps: Math.round(n / ((t - t0) / 1000)), worstFrameMs: Math.round(worst) }); }; requestAnimationFrame(f); })`);

await send("Page.enable"); await send("Runtime.enable");
await size(1440, 900);

// 1. The shop before the day starts, in day light.
await go(PAGE + "?theme=day");
await shot("01-shop-morning");
await send("Page.startScreencast", { format: "jpeg", quality: 72, maxWidth: 1280, maxHeight: 800, everyNthFrame: 4 });
recording = true;
await sleep(800);
await js(`document.querySelector('#composer').requestSubmit(), true`);
await sleep(2600); await shot("02-room-gathers");
await waitFor(`!!document.querySelector('.ticket')`, 20000, "first hand-off"); await sleep(500); await shot("03-handoff");
await waitFor(`document.querySelector('[aria-label^="Forge"]')?.getAttribute('aria-label').includes('Typing')`, 30000, "forge typing");
await key("2"); await sleep(1200); await shot("04-lean-in-terminal");
await waitFor(`!!document.querySelector('.slip')`, 30000, "approval slip"); await sleep(600); await shot("05-approval-slip");
await sleep(900); await key("A", true); await sleep(250); await shot("05b-stamped");
await waitFor(`document.querySelectorAll('.ticket').length > 0`, 30000, "hand-off to lens"); await sleep(400); await shot("06-handoff-to-lens");
await key("Escape");
await waitFor(`!!document.querySelector('.broadsheet')`, 60000, "the day's sheet"); await sleep(800); await shot("07-day-sheet");
await js(`[...document.querySelectorAll('.broadsheet button')].pop().click(), true`); await sleep(500); await shot("07b-day-done");
recording = false;
note("day fps " + JSON.stringify(await fps(2000)));

// 2. Focus view, then back.
await key("f"); await sleep(600); await shot("08-focus-view");
await key("f"); await sleep(600);

// 3. A new hire walks in.
recording = true;
await js(`document.querySelector('#doorFx').click(), true`); await sleep(500); await shot("09-hire-sheet");
await js(`document.querySelector('.sheet form, form.sheet').requestSubmit(), true`);
await sleep(1500); await shot("10-new-hire-walks");
await sleep(2500); await shot("11-new-hire-desk");
recording = false;
await send("Page.stopScreencast");

// 4. Search.
await js(`window.__shop.openSearch(), true`); await sleep(300);
await js(`(() => { const i = document.querySelector('.palette input'); i.value = 'pricing'; i.dispatchEvent(new Event('input')); return true; })()`);
await shot("12-search"); await key("Escape"); await js(`document.querySelector('.overlay')?.remove(), true`);

// 5. Night.
await go(PAGE + "?theme=night&auto=1");
await waitFor(`!!document.querySelector('.slip')`, 40000, "night slip"); await key("2"); await sleep(1000); await shot("13-night-approval");
await key("Escape"); await sleep(500); await shot("13b-night-shop");

// 6. Narrow.
await size(390, 844, true);
await go(PAGE + "?theme=day"); await shot("14-narrow-shop");
await js(`window.__shop.openBot(window.__shop.bots[1]), true`); await sleep(600); await shot("15-narrow-lean");
await key("Escape"); await key("f"); await sleep(500); await shot("16-narrow-focus");
await js(`document.querySelector('.crew-btn')?.click(), true`); await sleep(400); await shot("16b-narrow-crew-list");

// 7. Twenty bots, busy, for smoothness.
await size(1920, 1080);
await go(PAGE + "?theme=day&bots=20&auto=1"); await sleep(4000);
note("twenty bots fps " + JSON.stringify(await fps(4000)));
await shot("17-twenty-bots");

writeFileSync(join(OUT, "errors.txt"), errors.length ? errors.join("\n") + "\n" : "none\n");
writeFileSync(join(OUT, "log.txt"), log.join("\n") + "\n");
note(`${errors.length} errors, ${frameN} frames`);
ws.close(); chrome.kill(); process.exit(0);
