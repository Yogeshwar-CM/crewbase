/* The page itself: wires the shop, the posters and the small experiments below it. */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const F = window.CrewFaces;
  const { createPress, clamp } = window.CrewPress;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cap = (name) => name[0].toUpperCase() + name.slice(1);

  const press = createPress({
    makeCanvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; },
    Path2D, faces: F,
  });

  $$(".plate").forEach((el) => (el.dataset.t = el.textContent.trim()));

  // ---- Canvases: sized to their box, drawn only while on screen --------------

  const views = [];
  /** `draw(ctx, dt, time)` runs every frame while visible, or once per change when motion is off. */
  function view(canvas, { resize, run, draw }) {
    const ctx = canvas.getContext("2d");
    const v = { canvas, visible: false, dirty: true, ctx, run, draw };
    const fit = () => {
      if (!v.visible) { v.ready = false; return; } // sized when it scrolls near
      const box = canvas.getBoundingClientRect();
      if (!box.width) return;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = Math.round(box.width * dpr), h = Math.round(box.height * dpr);
      if (canvas.width === w && canvas.height === h && v.ready) return;
      canvas.width = w; canvas.height = h;
      resize(box.width, box.height, dpr);
      v.ready = v.dirty = true;
      draw(ctx, 0, clock);
    };
    v.refit = () => { v.ready = false; fit(); };
    new ResizeObserver(fit).observe(canvas);
    new IntersectionObserver((e) => { v.visible = e[e.length - 1].isIntersecting; if (v.visible && !v.ready) fit(); wake(); }, { rootMargin: "240px" }).observe(canvas);
    views.push(v);
    return v;
  }
  let clock = 0, last = 0, raf = 0;
  function wake() {
    if (!raf && !document.hidden && views.some((v) => v.visible || v.busy?.())) { last = performance.now(); raf = requestAnimationFrame(tick); }
  }
  function tick(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += dt;
    let live = false;
    for (const v of views) {
      // A run in progress keeps going while you read the channel further down.
      const busy = v.busy?.(), shown = v.visible && v.ready;
      if (!shown && !busy) continue;
      if (still && !v.dirty && !busy) continue;
      v.run?.(dt);
      live = true;
      if (!shown) { v.dirty = true; continue; }
      v.dirty = false;
      v.draw(v.ctx, dt, clock);
    }
    if (live) raf = requestAnimationFrame(tick);
  }
  document.addEventListener("visibilitychange", wake);

  // The second plate drifts a little with the pointer, on every headline.
  const root = document.documentElement;
  if (!still) {
    root.style.setProperty("--rx", "4"); root.style.setProperty("--ry", "-2.4");
    let from = 0;
    const settle = (now) => {
      from ||= now;
      const t = clamp((now - from) / 900), k = 1 - (1 - t) ** 4;
      root.style.setProperty("--rx", (4 - 3.4 * k).toFixed(3)); root.style.setProperty("--ry", (-2.4 + 3 * k).toFixed(3));
      if (t < 1) requestAnimationFrame(settle);
      else addEventListener("pointermove", drift, { passive: true });
    };
    let queued = false;
    const drift = (e) => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        root.style.setProperty("--rx", (0.6 + (e.clientX / innerWidth - 0.5) * 0.9).toFixed(3));
        root.style.setProperty("--ry", (0.6 + (e.clientY / innerHeight - 0.5) * 0.9).toFixed(3));
      });
    };
    requestAnimationFrame(settle);
  }

  // ---- The shop ----------------------------------------------------------------

  const bubble = $("#bubble"), log = $("#log"), stageBox = $("#stage");
  const panes = { ticket: $("#ticket"), ask: $("#ask"), going: $("#going"), won: $("#won") };
  const going = $("#going-text"), note = $("#ticket-note"), jobInput = $("#job");
  const shown = { pane: "", handle: "" };
  const told = $("#told");
  let job = jobInput.value, approved = true, pending = null, askTimer = 0, skipping = false, speaker = null, swappedAt = 0;

  const bench = $("#bench");
  function show(name) {
    // Swapping panes hides whatever had focus, so the new pane takes it: the pane, not a button in it.
    const held = bench.contains(document.activeElement);
    for (const [key, el] of Object.entries(panes)) el.hidden = key !== name;
    note.hidden = name !== "ticket";
    shown.pane = name;
    swappedAt = performance.now();
    if (held && name !== "ticket") panes[name].focus({ preventScroll: true });
  }
  /** Swallows the second half of a double press aimed at the pane before. */
  const ready = () => performance.now() - swappedAt > 350;
  const mention = (text) => {
    const p = document.createElement("p");
    for (const part of text.split(/(@[\w-]+)/)) {
      if (part[0] === "@") { const i = document.createElement("i"); i.textContent = part; p.append(i); }
      else p.append(part);
    }
    return p;
  };
  function face(handle, size, state = "idle", look = false) {
    const el = document.createElement("span");
    F.mount(el, F.faceFromSeed(handle), { size, state, look });
    return el;
  }
  let openGate = null;
  /** The prompt shows up in the channel as well, for whoever is reading along there. */
  function choice(label, value, cls) {
    const b = document.createElement("button");
    b.type = "button"; b.className = cls; b.textContent = label;
    b.addEventListener("click", () => answer(value));
    return b;
  }
  function entry(kind, text) {
    const li = document.createElement("li");
    li.className = "new";
    if (kind === "you") { li.classList.add("you"); li.append(mention(text)); }
    else if (kind === "gate") {
      li.classList.add("gate");
      const p = document.createElement("p"), c = document.createElement("code");
      c.textContent = text.command;
      if (text.yes === undefined) {
        p.append("Forge wants to run ", c);
        li.append(p, choice("Allow once", "allow", "btn"), choice("Deny", "deny", "btn paper-btn"));
        openGate = li;
        return void log.append(li);
      }
      if (text.yes) p.append("You allowed ", c, " once"); else p.append("You said no to ", c);
      li.append(p);
      if (openGate) { openGate.replaceWith(li); openGate = null; return; }
    } else {
      li.dataset.bot = kind;
      const b = document.createElement("b");
      b.textContent = cap(kind);
      const f = face(kind, 52); f.classList.add("log-face");
      li.append(f, b, mention(text));
    }
    log.append(li);
  }
  $$("#log [data-bot]").forEach((li) => { const f = face(li.dataset.bot, 52); f.classList.add("log-face"); li.prepend(f); });

  function answer(value) {
    if (!pending) return;
    clearTimeout(askTimer);
    const p = pending;
    pending = null;
    approved = value === "allow";
    entry("gate", { command: p.command, yes: approved });
    show("going");
    going.textContent = approved ? "Forge is running it." : "Forge is moving on without it.";
    p.answer(value);
    wake();
  }

  const stage = window.CrewStage.createStage({
    press, still,
    on: {
      say(who, text) {
        speaker = who;
        if (!who) { bubble.hidden = true; return; }
        entry(who, text);
        bubble.textContent = text;
        told.textContent = `${cap(who)}: ${text}`;
        going.textContent = { atlas: "Atlas is planning.", forge: "Forge is building." }[who] || `${cap(who)} is checking.`;
        if (!skipping) popBubble();
      },
      hop(from, to) { speaker = null; bubble.hidden = true; going.textContent = `${cap(from)} hands it to ${cap(to)}.`; },
      ask(req) {
        // Skipping stops here too. Only the visitor gets to say yes.
        pending = req;
        $("#ask-cmd").textContent = req.command;
        told.textContent = `Forge wants to run ${req.command}. Allow once, or deny?`;
        if (skipping) popBubble();
        entry("gate", { command: req.command });
        show("ask");
        askTimer = setTimeout(() => answer("deny"), 120000);
      },
      done() { bubble.hidden = true; printPoster(); told.textContent = "The poster is printed."; show("won"); },
    },
  });
  function popBubble() {
    bubble.hidden = false;
    placeBubble(speaker);
    bubble.style.animation = "none"; void bubble.offsetWidth; bubble.style.animation = "";
  }
  function placeBubble(who) {
    const a = stage.anchor(who), w = stageBox.clientWidth;
    const bw = bubble.offsetWidth, bh = bubble.offsetHeight;
    const x = clamp(a.x - bw / 2, 10, w - bw - 10);
    bubble.style.left = `${x}px`;
    bubble.style.top = `${a.y - bh + 14}px`;
    bubble.style.setProperty("--tail", `${clamp(a.x - x, 26, bw - 26)}px`);
  }

  const shop = view($("#shop"), {
    resize(...box) { stage.resize(...box); if (speaker && !bubble.hidden) placeBubble(speaker); },
    run: stage.update,
    draw: (ctx) => stage.draw(ctx),
  });
  shop.busy = stage.busy;
  stage.idle();
  stage.settle(still ? 200 : 40);
  shop.dirty = true;

  function start(text) {
    job = text.trim().replace(/\s+/g, " ").slice(0, 60) || "Fix the login bug by Friday";
    jobInput.value = job;
    skipping = false; pending = null; speaker = null;
    clearTimeout(askTimer);
    bubble.hidden = true;
    log.replaceChildren(); openGate = null;
    entry("you", job);
    const words = job.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 5);
    while (words.length > 1 && /^(a|an|the|by|to|for|of|on|in|at|and|or|is|with|from|my|our)$/.test(words.at(-1))) words.pop();
    $("#channel-name").textContent = `#${words.join("-") || "job"}`;
    going.textContent = "Atlas is reading it.";
    show("going");
    stage.run(job);
    wake();
  }
  $("#ticket").addEventListener("submit", (e) => { e.preventDefault(); start(jobInput.value); });
  $$("[data-try]").forEach((b) => b.addEventListener("click", () => start(b.dataset.try)));
  $$("[data-answer]").forEach((b) => b.addEventListener("click", () => ready() && answer(b.dataset.answer)));
  $("#skip-run").addEventListener("click", () => {
    if (!ready()) return;
    skipping = true;
    bubble.hidden = true;
    for (let i = 0; i < 4000 && stage.busy() && !pending; i++) stage.update(1 / 30);
    skipping = false;
    shop.dirty = true;
    wake();
  });
  $("#again").addEventListener("click", () => { stage.idle(true); shop.dirty = true; wake(); show("ticket"); jobInput.focus({ preventScroll: true }); jobInput.select(); });

  // ---- Posters ------------------------------------------------------------------

  const poster = $("#poster");
  const print = () => ({ job, crew: stage.crew(), credit: `Planned by Atlas, built by Forge, checked by ${cap(stage.crew()[2])}${approved ? ", approved by you." : ". You said no to the command."}` });
  function printPoster() {
    const w = Math.round(Math.min(760, (poster.clientWidth || 380) * Math.min(devicePixelRatio || 1, 2)));
    poster.width = w; poster.height = Math.round((w * 4) / 3);
    press.drawPoster(poster.getContext("2d"), poster.width, poster.height, print());
    poster.setAttribute("aria-label", `A printed poster that says “${job}”, with the crew on it.`);
  }
  printPoster();
  let posterW = poster.clientWidth;
  new ResizeObserver(() => { if (Math.abs(poster.clientWidth - posterW) > 40) { posterW = poster.clientWidth; printPoster(); } }).observe(poster);
  $$("[data-save]").forEach((b) => b.addEventListener("click", () => {
    const c = press.makeCanvas(1800, 2400);
    press.drawPoster(c.getContext("2d"), 1800, 2400, print());
    c.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${job.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "crewbase"}-poster.png`;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, "image/png");
  }));

  // ---- Name one -------------------------------------------------------------------

  const nameInput = $("#name"), cli = $("#cli"), does = $("#does"), hireFace = $("#hire-face"), hireCmd = $("#hire-cmd");
  const hireBot = document.createElement("span");
  hireFace.append(hireBot);
  const photo = window.CrewScenes.createPhoto({ press, still });
  const nameBox = nameInput.parentElement, ruler = document.createElement("canvas").getContext("2d");
  /** Long names shrink so the whole handle stays on its line. */
  function fitName() {
    ruler.font = '100px "Dela Gothic One"';
    const wide = ruler.measureText(`@${nameInput.value}`).width / 100 + 0.12;
    nameBox.style.setProperty("--fit", `${Math.floor(nameBox.clientWidth / wide)}px`);
  }
  addEventListener("resize", fitName, { passive: true });
  function hire() {
    const clean = nameInput.value.toLowerCase().replace(/[^a-z0-9-]/g, "").replace(/^-+/, "");
    if (nameInput.value !== clean) {
      const at = nameInput.selectionStart - (nameInput.value.length - clean.length);
      nameInput.value = clean;
      nameInput.setSelectionRange(at, at);
    }
    const handle = clean || "scout";
    const quoted = does.value.trim().replace(/"/g, "'").replace(/[\\$`]/g, ""); // safe to paste in any shell
    hireCmd.replaceChildren("npx crewbase bot add ", handle, " ", whole(`--provider ${cli.value}`), " ", whole("--job"), ` "${quoted || "Say what it does"}"`);
    fitName();
    if (handle === shown.handle) return;
    shown.handle = handle;
    const spec = F.faceFromSeed(handle);
    $("#h-hire").closest("section").classList.toggle("alt", F.INKS[spec.ink].hex === "#FFB511"); // no yellow bots on yellow
    F.mount(hireBot, spec, { size: 400, state: "happy", look: true });
    clearTimeout(hire.t);
    hire.t = setTimeout(() => (hireBot.dataset.state = "idle"), 900);
    $("#cast-name").textContent = `@${handle}`;
    $("#cast").disabled = handle === "atlas" || handle === "forge"; // already there
    $("#foot-hire").textContent = `@${handle}`;
    photo.setHire(handle);
    if (photoView) photoView.dirty = true;
  }
  function whole(text) { const s = document.createElement("span"); s.className = "whole"; s.textContent = text; return s; }
  let photoView = null;
  [nameInput, does].forEach((el) => el.addEventListener("input", hire));
  cli.addEventListener("change", hire);
  // The visitor's bot takes over the checking, on stage, in the channel and on the poster.
  $("#cast").addEventListener("click", () => {
    stage.cast(shown.handle);
    $("#shop").setAttribute("aria-label", `Atlas, Forge and ${cap(shown.handle)}, three round cartoon bots, at work behind a print shop table.`);
    stageBox.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
    start(jobInput.value);
    panes.going.focus({ preventScroll: true });
  });
  $("[data-job]").addEventListener("click", (e) => {
    e.preventDefault();
    stageBox.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
    if (!panes.ticket.hidden) jobInput.focus({ preventScroll: true });
  });
  hire();

  // ---- Memory ----------------------------------------------------------------------

  const memory = $("#memory"), say = $("#quiz-say"), quizFace = face("atlas", 104, "idle", true);
  $("#quiz-face").append(quizFace);
  const ASKS = {
    ship: { find: /\b(ship|release|deploy|launch)/i, miss: "It doesn't say. Tell me once and I'll write it down." },
    name: { find: /\b(call me|my name|i'm|i am)\b/i, miss: "You never told me. What should I put?" },
    report: { find: /\b(report|summar|brief|lines?)\b/i, miss: "Nothing in here about reports, so I'd guess. Better if you tell me." },
  };
  function reply(text) {
    say.textContent = text;
    quizFace.dataset.state = "talking";
    clearTimeout(reply.t);
    reply.t = setTimeout(() => (quizFace.dataset.state = "idle"), 1300);
  }
  $$("[data-q]").forEach((b) => b.addEventListener("click", () => {
    const { find, miss } = ASKS[b.dataset.q];
    const lines = memory.value.split("\n");
    const at = lines.findIndex((l) => !l.trim().startsWith("#") && find.test(l));
    reply(at < 0 ? miss : `“${lines[at].replace(/^\s*[-*]\s*/, "").trim()}” Line ${at + 1}.`);
  }));
  function fitMemory() { memory.style.height = "auto"; memory.style.height = `${memory.scrollHeight + 2}px`; }
  new ResizeObserver(() => { if (memory.clientWidth !== fitMemory.w) { fitMemory.w = memory.clientWidth; fitMemory(); } }).observe(memory);
  memory.addEventListener("input", () => { fitMemory(); quizFace.dataset.state = "thinking"; clearTimeout(reply.t); reply.t = setTimeout(() => (quizFace.dataset.state = "idle"), 900); });

  // ---- Night ------------------------------------------------------------------------

  const { createNight, clock: clockText } = window.CrewScenes;
  const night = createNight({ press, still });
  const hour = $("#hour");
  let nightT = +hour.value, nightShown = nightT;
  const nightView = view($("#night"), {
    resize: night.resize,
    draw(ctx, dt, time) {
      nightShown += (nightT - nightShown) * (still ? 1 : Math.min(1, dt * 14));
      if (Math.abs(nightT - nightShown) < 0.5) nightShown = nightT;
      night.draw(ctx, nightShown, time);
    },
  });
  function setHour() {
    nightT = +hour.value;
    const text = clockText(nightT), told = night.describe(nightT);
    $("#night-clock").textContent = text;
    if ($("#night-say").textContent !== told) $("#night-say").textContent = told;
    hour.setAttribute("aria-valuetext", `${text}. ${told}`);
    nightView.dirty = true;
    wake();
  }
  hour.addEventListener("input", setHour);
  setHour();

  photoView = view($("#photo"), { resize: photo.resize, draw(ctx, _, time) { photo.draw(ctx, time); } });

  function track(canvas, target) {
    addEventListener("pointermove", (e) => {
      const r = canvas.getBoundingClientRect();
      target.look(r.bottom < -200 || r.top > innerHeight + 200 ? null : { x: e.clientX - r.left, y: e.clientY - r.top });
    }, { passive: true });
  }
  if (!still) { track($("#shop"), stage); track($("#photo"), photo); }

  // ---- How far it can go ---------------------------------------------------------------

  const LEVELS = {
    "read-only": {
      say: "It can look and plan, and that's all. Good for a reviewer.",
      rows: ["yes", "no", "no", "no"],
      flags: ["--permission-mode plan", "read-only sandbox", "--approval-mode plan"],
    },
    workspace: {
      say: "The default. It can change files in its own folder. Claude Code and Codex bots stop and ask you before anything riskier.",
      rows: ["yes", "yes", "ask", "ask"],
      flags: ["--permission-mode acceptEdits", "workspace-write sandbox", "--approval-mode auto_edit"],
    },
    full: {
      say: "It never asks. Only use this in a folder you'd be happy to lose.",
      rows: ["yes", "yes", "yes", "yes"],
      flags: ["--dangerously-skip-permissions", "danger-full-access sandbox", "--yolo"],
    },
  };
  const WORD = { yes: "Goes ahead", ask: "Asks you", no: "Can't" };
  const stamps = $$("#reach-rows .stamp");
  function setLevel(name) {
    const level = LEVELS[name];
    $("#level-say").textContent = level.say;
    $("#level-name").textContent = { "read-only": "Read only", workspace: "Workspace", full: "Full" }[name];
    ["claude", "codex", "gemini"].forEach((id, i) => ($(`#flag-${id}`).textContent = level.flags[i]));
    let n = 0;
    stamps.forEach((el, i) => {
      const next = level.rows[i];
      const changed = !el.classList.contains(next);
      el.className = `stamp ${next}`;
      el.textContent = WORD[next];
      el.style.setProperty("--r", `${[-3, 2.4, -2, 3.2][(i + name.length) % 4]}deg`);
      if (changed) { el.style.setProperty("--d", `${n++ * 0.09}s`); void el.offsetWidth; el.classList.add("hit"); }
    });
  }
  $$("[name=level]").forEach((r) => r.addEventListener("change", () => setLevel(r.value)));
  setLevel($("[name=level]:checked").value);

  // ---- Copy, downloads, stars -------------------------------------------------------------

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back */ }
    const area = document.createElement("textarea");
    area.value = text; area.style.cssText = "position:fixed;opacity:0";
    document.body.append(area); area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { /* not allowed here */ }
    area.remove();
    return ok;
  }
  $$("[data-copy], [data-copy-from]").forEach((b) => b.addEventListener("click", async () => {
    const ok = await copy(b.dataset.copy || $(`#${b.dataset.copyFrom}`).textContent);
    const mark = $(".copied", b);
    mark.textContent = ok ? "Copied" : "Select it to copy";
    if (b.dataset.copyFrom) b.firstChild.textContent = "";
    clearTimeout(b.t);
    b.t = setTimeout(() => { mark.textContent = ""; if (b.dataset.copyFrom) b.firstChild.textContent = "Copy"; }, 1600);
  }));

  function system() {
    const ua = navigator.userAgent || "";
    if (/android|iphone|ipad|ipod|mobile/i.test(ua) || (/mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1)) return null;
    const p = (navigator.userAgentData?.platform || navigator.platform || ua).toLowerCase();
    return p.includes("mac") ? "mac" : p.includes("win") ? "windows" : p.includes("linux") ? "linux" : null;
  }
  async function isIntel() {
    try { return (await navigator.userAgentData.getHighEntropyValues(["architecture"])).architecture === "x86"; } catch { return null; }
  }
  (async () => {
    const os = system();
    const links = $$("#files a");
    const intel = os === "mac" ? await isIntel() : null;
    const mine = { mac: intel ? links[1] : links[0], windows: links[2], linux: links[3] }[os];
    const main = $("[data-download]");
    if (mine) {
      // Safari and Firefox can't tell an Intel Mac from an M-series one, so there the button leads to the list.
      const unsure = os === "mac" && intel === null;
      $("[data-download-label]").textContent = { mac: "Download for Mac", windows: "Download for Windows", linux: "Download for Linux" }[os];
      if (!unsure) mine.parentElement.classList.add("mine");
      main.href = unsure ? "#get" : mine.href;
    } else main.href = "#get";
    try {
      const api = "https://api.github.com/repos/Yogeshwar-CM/crewbase";
      const get = (url) => fetch(url, { headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.json() : null));
      const [release, repo] = await Promise.all([get(`${api}/releases/latest`), get(api)]);
      for (const a of links) {
        const asset = release?.assets?.find((x) => new RegExp(a.dataset.re).test(x.name));
        if (asset) a.href = asset.browser_download_url;
      }
      if (release?.tag_name) $("[data-version]").textContent = release.tag_name.replace(/^v/, "");
      if (mine && main.href.includes("/download/")) main.href = mine.href;
      if (repo?.stargazers_count >= 25) { const s = $("[data-stars]"); s.textContent = repo.stargazers_count.toLocaleString("en"); s.hidden = false; }
    } catch { /* offline or rate limited: the links already work */ }
  })();

  // Canvas type needs the real font, so repaint once it is in.
  Promise.all(['40px "Dela Gothic One"', '500 20px "Atkinson Hyperlegible Next"'].map((f) => document.fonts?.load(f))).then(() => { printPoster(); fitName(); fitMemory(); views.forEach((v) => v.refit()); wake(); }).catch(() => {});
  wake();
})();
