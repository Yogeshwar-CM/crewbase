/*
 * The shop floor: three bots at a table, and one sheet of paper that goes
 * between them. The run is a script (a generator that yields how long to wait
 * or what to wait for), so it can be stepped with any clock.
 */
(() => {
  "use strict";

  const { INK, KEY, PAPER, TAU, clamp, lerp, ease, easeOut, hash, random } = window.CrewPress;

  /** Critically damped-ish spring toward a target. */
  function chase(s, target, dt, stiff = 170, damp = 20) {
    s.v += ((target - s.x) * stiff - s.v * damp) * dt;
    s.x += s.v * dt;
    return s.x;
  }
  const S = (x = 0) => ({ x, v: 0 });

  /**
   * What each bot says. Scripted, and the page says so. The first word of the
   * job picks the script. Keys ending in No are for when the visitor denies the
   * command: nobody then claims it was run.
   */
  const SCRIPTS = {
    fix: {
      plan: "Reproduce it first, then fix it, then prove it. @forge, you're up.",
      build: "Found the cause. Before I call it fixed I want to run the tests.", command: "npm test",
      ran: "Tests pass with the fix in. @lens, have a look?", ranNo: "Okay, I won't run them. @lens, this fix is untested.",
      note: "It works, but nothing stops it coming back. @forge, add a test for it.", noteNo: "Reads right. Nothing stops it coming back, though. @forge, add a test for it.",
      done: "Added. It fails without the fix. @lens?", doneNo: "Added, but I haven't run it. @lens?",
      end: "That's the one. Print it.", endNo: "Fine by me. Run the tests before you ship it.",
    },
    write: {
      plan: "Start with who reads it and what they came for. @forge, take the draft.",
      build: "Draft is on the page. I'd like the commit list so the facts are right.", command: "git log --oneline -50",
      ran: "Checked against the commits. @lens, read it cold?", ranNo: "Okay, no git. @lens, I couldn't check the facts.",
      note: "Good, but the third line isn't in any commit. @forge, cut it.", noteNo: "Reads well. I can't tell if line three is true. @forge, flag it.",
      done: "Cut. @lens?", doneNo: "Flagged for a human. @lens?",
      end: "That's the one. Print it.", endNo: "Good. Check that line before it goes out.",
    },
    research: {
      plan: "Three questions, and a source for each answer. @forge, start digging.",
      build: "Answers are in. I want to fetch the pages I'm quoting.", command: "curl -sL https://example.com/pricing",
      ran: "Sources saved next to the notes. @lens, check my quotes?", ranNo: "Okay, nothing fetched. @lens, these quotes are unchecked.",
      note: "Two of these sources quote each other. @forge, find a separate one.", noteNo: "Then the reader has to know that. @forge, say so at the top.",
      done: "Swapped it for one that did its own test. @lens?", doneNo: "It's the first line now. @lens?",
      end: "That's the one. Print it.", endNo: "Honest enough. Check the quotes before you use them.",
    },
    make: {
      plan: "I cut it into three pieces that fit in a day. @forge, first one's yours.",
      build: "First version is on the table. I need to build it to see it run.", command: "npm run build",
      ran: "It builds. @lens, try to break it?", ranNo: "Okay, not built. @lens, nobody has seen this run.",
      note: "Broke it. It falls over when the list is empty. @forge, handle that.", noteNo: "An empty list would trip it. @forge, handle that.",
      done: "Handled. Try again, @lens?", doneNo: "Handled, still not built. @lens?",
      end: "That's the one. Print it.", endNo: "Good so far. Build it before you trust it.",
    },
  };
  function script(job) {
    const j = job.toLowerCase(), first = j.match(/[\p{L}]+/u)?.[0] || "";
    if (/^(fix|debug|repair|patch|resolve|stop|unbreak)$/.test(first)) return SCRIPTS.fix;
    if (/^(write|draft|document|reply|answer|post|summari[sz]e|translate|rewrite|email|announce)$/.test(first)) return SCRIPTS.write;
    if (/^(find|research|compare|investigate|why|which|what|how|pick|choose|look|check|review|explain)$/.test(first)) return SCRIPTS.research;
    if (/\b(bug|bugs|broken|crash|crashes|crashing|flaky|failing|regression)\b/.test(j)) return SCRIPTS.fix;
    return SCRIPTS.make;
  }

  function createStage({ press, still = false, on = {} }) {
    const names = ["atlas", "forge", "lens"];
    // With motion off, poses cut from one to the next instead of travelling.
    const spring = still ? (s, target) => { s.v = 0; return (s.x = target); } : chase;
    const actors = names.map((name, i) => ({
      name, bot: press.bot(name), phase: i * 1.7,
      lookX: S(), lookY: S(), lift: S(), lean: S(), squash: S(), talk: S(), sway: S(),
      want: { look: null, lift: 0, lean: 0, mood: "idle", talk: 0, act: null },
      blink: 0, nextBlink: 1.2 + i * 1.1, hit: 0,
    }));
    const [atlas, forge, lens] = actors;
    let W = 1200, H = 440, size = 300, tableY = 340, spots = [];
    let time = 0;
    let pointer = null;
    let shake = 0;
    const sheet = { slot: S(0), from: 0, hop: 0, hopping: false, step: 0, off: 1, job: "", show: 0, raise: 0, art: null, artKey: "" };
    const burst = [];
    let running = null, waiting = null;
    let backdrop = null;
    let scale = 1;
    const line = ["Write the changelog", "Ship dark mode", "Find out why the build is slow", "Refactor the retry logic"];

    function resize(w, h, dpr) {
      W = w; H = h; scale = dpr;
      const narrow = W < 720;
      size = Math.min(H * 0.8, W / (narrow ? 2.62 : 3.1));
      tableY = H - Math.max(54, size * 0.25);
      const gap = Math.min(size * (narrow ? 0.86 : 0.99), W * 0.36);
      spots = [W / 2 - gap, W / 2, W / 2 + gap];
      backdrop = null;
      sheet.artKey = "";
    }

    // ---- Backdrop: sun, dots, drying line, table (drawn once per size) -------

    function paintBackdrop() {
      backdrop = press.makeCanvas(Math.ceil(W * scale), Math.ceil(H * scale));
      const c = backdrop.getContext("2d");
      c.scale(scale, scale);
      c.fillStyle = INK.pink;
      c.fillRect(0, 0, W, H);
      // The sun is knocked out of the pink and printed in yellow, a little out of
      // register, so one side overprints to red and the other shows bare paper.
      const r = Math.min(tableY * 0.95, W * 0.46);
      press.grain(c, W, H, 0.6);
      const fade = c.createLinearGradient(0, 0, 0, Math.min(90, H * 0.24));
      fade.addColorStop(0, INK.pink);
      fade.addColorStop(1, "rgba(255,72,176,0)");
      c.fillStyle = fade;
      c.fillRect(0, 0, W, H * 0.24);
      const slip = clamp(size * 0.03, 4, 11);
      const cy = tableY + size * 0.02;
      const disc = (x, y) => { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); };
      c.fillStyle = PAPER;
      disc(W / 2 + slip, cy - slip * 0.7);
      c.save();
      c.globalCompositeOperation = "multiply";
      c.fillStyle = INK.sun;
      disc(W / 2, cy);
      c.save();
      c.clip();
      c.globalCompositeOperation = "source-over";
      press.grain(c, W, H, 0.7);
      c.restore();
      press.halftone(c, 0, H * 0.42, W, tableY - H * 0.42, clamp(W / 130, 6, 11), 0.42, (x, y) => {
        const d = Math.hypot(x - W / 2, y - cy);
        return d < r + slip * 1.6 ? 0 : clamp((y - H * 0.46) / (tableY - H * 0.36)) * 0.75;
      });
      c.restore();

      // Earlier jobs, drying on a line in whatever room the crew leaves.
      const free = spots[0] - size * 0.46;
      if (free > 96) {
        const two = free > 330;
        const pw = clamp(free * (two ? 0.4 : 0.66), 76, 190), ph = pw * 4 / 3;
        const y0 = Math.max(10, tableY * 0.16);
        c.strokeStyle = KEY;
        c.lineWidth = 2.5;
        const rope = (x0, x1) => { c.beginPath(); c.moveTo(x0, y0 - 4); c.quadraticCurveTo((x0 + x1) / 2, y0 + 16, x1, y0 - 34); c.stroke(); };
        rope(-10, free + size * 0.5);
        rope(W + 10, W - free - size * 0.5);
        const at = two ? [0.22, 0.72] : [0.46];
        const hang = at.map((f, i) => [free * f, i ? -0.03 : 0.04]).concat(at.map((f, i) => [W - free * f, i ? 0.035 : -0.045]));
        hang.forEach(([x, rot], i) => {
          c.save();
          c.translate(x, y0 + 6);
          c.rotate(rot);
          c.fillStyle = "rgba(61,31,155,.5)";
          c.fillRect(-pw / 2 + 8, 10, pw, ph);
          c.save();
          c.translate(-pw / 2, 2);
          press.drawPoster(c, pw, ph, { job: line[i] });
          c.restore();
          c.fillStyle = KEY;
          for (const px of [-pw * 0.3, pw * 0.3]) c.fillRect(px - 3.5, -9, 7, 20);
          c.restore();
        });
      }
    }

    function paintTable(c) {
      c.fillStyle = INK.violet;
      c.fillRect(0, tableY, W, H - tableY + 40);
      c.fillStyle = "#5A35C9";
      c.fillRect(0, tableY, W, 5);
      c.save();
      c.fillStyle = INK.night;
      c.globalAlpha = 0.55;
      for (const [i, x] of spots.entries()) {
        const a = actors[i];
        c.beginPath();
        c.ellipse(x, tableY + size * 0.045, size * (0.36 - a.lift.x * 0.12), size * 0.034, 0, 0, TAU);
        c.fill();
      }
      c.restore();
    }

    // ---- The sheet -----------------------------------------------------------

    function sheetArt() {
      const w = Math.round(size * 0.66 * scale), h = Math.round((w * 4) / 3);
      const off = Math.round(sheet.off * 40) / 40;
      const key = [sheet.job, sheet.step, off, w, lens.name].join("|");
      if (key === sheet.artKey && sheet.art) return sheet.art;
      sheet.artKey = key;
      if (!sheet.art || sheet.art.width !== w) sheet.art = press.makeCanvas(w, h);
      const c = sheet.art.getContext("2d");
      press.drawPoster(c, w, h, { job: sheet.job || " ", crew: names, step: sheet.step, off });
      return sheet.art;
    }

    function drawSheet(c) {
      if (sheet.show <= 0.01) return;
      const art = sheetArt();
      const up = ease(clamp(sheet.raise));
      const p = clamp(sheet.slot.x, 0, 2);
      const i = Math.floor(Math.min(p, 1.999));
      const x = lerp(lerp(spots[i], spots[i + 1], p - i), W / 2, up);
      const arc = sheet.hopping ? Math.sin(clamp(sheet.hop) * Math.PI) : 0;
      const w = lerp(size * 0.56, Math.min(size * 0.78, (H - 14) * 0.7), up) * (0.6 + 0.4 * easeOut(clamp(sheet.show)));
      const flat = lerp(0.3, 1, up);
      const h = (w * 4 / 3) * flat;
      const bottom = lerp(tableY + size * 0.205, tableY + size * 0.1, up) - arc * size * 0.3 - (1 - easeOut(clamp(sheet.show))) * size * 0.9;
      const skew = lerp(-0.42, 0, up) * (1 - arc * 0.6);
      c.save();
      c.translate(x, bottom);
      c.transform(1, 0, skew, 1, 0, 0);
      c.rotate(arc * 0.12);
      c.fillStyle = `rgba(23,24,31,${0.34 - arc * 0.18})`;
      c.fillRect(-w / 2 + 7 + arc * 10, -h + 6 + arc * size * 0.26, w, h);
      c.drawImage(art, -w / 2, -h, w, h);
      c.restore();
    }

    // ---- Actors --------------------------------------------------------------

    function drawTool(c, a, x, y) {
      // Forge's stamp block and Atlas's pencil, in stage pixels.
      const k = size / 100;
      c.save();
      c.translate(x, y);
      c.scale(k, k);
      if (a === forge) {
        c.fillStyle = KEY;
        c.beginPath(); c.roundRect(-5, -13, 10, 14, 3); c.fill();
        c.fillStyle = sheet.step >= 3 ? KEY : sheet.step >= 2 ? INK.sun : INK.red;
        c.beginPath(); c.roundRect(-17, 0, 34, 7, 2); c.fill();
        c.fillStyle = KEY;
        c.fillRect(-17, 5.4, 34, 3);
      } else {
        c.rotate(0.5);
        c.fillStyle = INK.sun;
        c.fillRect(-1.9, -22, 3.8, 19);
        c.fillStyle = PAPER;
        c.beginPath(); c.moveTo(-1.9, -3); c.lineTo(1.9, -3); c.lineTo(0, 2); c.fill();
        c.fillStyle = KEY;
        c.beginPath(); c.moveTo(-0.7, 0.2); c.lineTo(0.7, 0.2); c.lineTo(0, 2); c.fill();
        c.fillStyle = INK.red;
        c.fillRect(-1.9, -25, 3.8, 3);
      }
      c.restore();
    }

    function drawActor(c, a, i) {
      const { geo } = a.bot;
      const k = size / 100;
      const breathe = still ? 0 : Math.sin(time * 1.9 + a.phase) * 0.012;
      const sq = a.squash.x;
      const x = spots[i] + a.lean.x * size * 0.09;
      const y = tableY + size * 0.03 - a.lift.x * size * 0.3;
      const pose = {
        look: [a.lookX.x, a.lookY.x], blink: a.blink, mood: a.want.mood, talk: a.talk.x,
        sx: 1 + sq * 0.12 - breathe * 0.6, sy: 1 - sq * 0.14 + breathe,
        rot: a.lean.x * 0.07, sway: a.sway.x,
      };
      const local = (sx, sy) => [(sx - x) / k + geo.cx, (sy - y) / k + geo.bottom];
      const up = ease(clamp(sheet.raise));
      const beat = still ? 0 : time;
      let tool = null;
      const act = a.want.act;
      if (up > 0.3 && i === 1) {
        // Hold the finished poster by its top edge.
        const w = Math.min(size * 0.78, (H - 14) * 0.7);
        const top = tableY + size * 0.1 - (w * 4) / 3;
        pose.hands = [[...local(spots[1] - w * 0.3, top + 3), true], [...local(spots[1] + w * 0.3, top + 3), true]];
      } else if (act === "draw") {
        const hx = spots[i] + Math.sin(beat * 7) * size * 0.13, hy = tableY + size * 0.075 + Math.sin(beat * 11) * size * 0.02;
        pose.hands = [[...local(spots[i] - size * 0.32, tableY + size * 0.1), true], local(hx + size * 0.1, hy - size * 0.09)];
        tool = [hx + size * 0.045, hy];
      } else if (act === "stamp") {
        const lift = a.hit;
        const hx = spots[i] + size * 0.02, hy = tableY + size * 0.04 - lift * size * 0.36;
        pose.hands = [local(hx - size * 0.055, hy - size * 0.075), local(hx + size * 0.055, hy - size * 0.075)];
        tool = [hx, hy];
      } else if (act === "wave") {
        const wv = Math.sin(beat * 9) * 5;
        pose.hands = [[geo.left - 13, geo.cy - 20 + wv], [geo.right + 13, geo.cy - 20 - wv]];
      } else if (act === "ask") {
        pose.hands = [[geo.left - 8, geo.cy + 6], [geo.right + 12, geo.cy - 24 + Math.sin(beat * 5) * 1.5]];
      } else {
        const rest = tableY + size * 0.045 - a.lift.x * size * 0.12;
        pose.hands = [[...local(spots[i] - size * 0.34, rest), true], [...local(spots[i] + size * 0.34, rest), true]];
      }
      const hands = pose.hands;
      pose.hands = null;
      press.drawBot(c, a.bot, x, y, size, pose);
      return { hands, x, y, k, geo, tool };
    }

    function drawHands(c, a, d, grip) {
      c.save();
      c.translate(d.x, d.y);
      c.rotate(a.lean.x * 0.07);
      c.scale(d.k, d.k);
      c.translate(-d.geo.cx, -d.geo.bottom);
      const ay = d.geo.cy + 13;
      const [l, r] = d.hands;
      press.limb(c, a.bot, d.geo.left + 4, ay, l[0], l[1], grip ? 0 : -7, l[2]);
      press.limb(c, a.bot, d.geo.right - 4, ay, r[0], r[1], grip ? 0 : 7, r[2]);
      c.restore();
    }

    function splash(x, y, colorValue, n) {
      if (still) return;
      const r = random(hash(`${x}${time}${n}`));
      for (let i = 0; i < n; i++) {
        const a = -Math.PI * (0.1 + r() * 0.8);
        const v = size * (0.7 + r() * 1.5);
        burst.push({ x: x + (r() - 0.5) * size * 0.3, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: size * (0.007 + r() * 0.02), c: colorValue, life: 1 });
      }
    }

    function draw(c) {
      if (!backdrop) paintBackdrop();
      c.save();
      c.setTransform(scale, 0, 0, scale, 0, 0);
      c.pixelScale = scale;
      c.drawImage(backdrop, 0, 0, W, H);
      const jolt = still ? 0 : shake * size * 0.018;
      c.translate(0, jolt);
      const drawn = actors.map((a, i) => drawActor(c, a, i));
      paintTable(c);
      const up = sheet.raise > 0.3;
      if (!up) actors.forEach((a, i) => { if (a.want.act !== "stamp") drawHands(c, a, drawn[i]); });
      else actors.forEach((a, i) => drawHands(c, a, drawn[i]));
      drawSheet(c);
      if (up) drawHands(c, forge, drawn[1], true);
      actors.forEach((a, i) => {
        if (drawn[i].tool) drawTool(c, a, ...drawn[i].tool);
        if (!up && a.want.act === "stamp") drawHands(c, a, drawn[i]);
        else if (a.want.act === "draw") drawHands(c, a, drawn[i]);
      });
      for (const p of burst) {
        c.fillStyle = p.c;
        c.globalAlpha = clamp(p.life * 2) * clamp((H - p.y) / 24);
        c.beginPath();
        c.arc(p.x, p.y, p.r, 0, TAU);
        c.fill();
      }
      c.globalAlpha = 1;
      c.restore();
    }

    // ---- Time ----------------------------------------------------------------

    /** Springs go unstable on long steps, so a slow frame is taken as several short ones. */
    function update(dt) {
      const n = Math.max(1, Math.ceil(Math.min(dt, 0.1) * 60 - 0.01));
      for (let i = 0; i < n; i++) step(Math.min(dt, 0.1) / n);
    }

    function step(dt) {
      time += dt;
      shake *= Math.exp(-dt * 11);
      actors.forEach((a, i) => {
        const w = a.want;
        let look = w.look;
        if (!look && pointer) {
          const dx = pointer.x - spots[i], dy = pointer.y - (tableY - size * 0.45);
          const d = Math.hypot(dx, dy) || 1, reach = Math.min(1, d / (size * 0.8));
          look = [(dx / d) * reach, (dy / d) * reach];
        }
        look = look || [still ? 0 : Math.sin(time * 0.5 + a.phase * 2) * 0.35, 0.15];
        spring(a.lookX, look[0], dt, 210, 26);
        spring(a.lookY, look[1], dt, 210, 26);
        spring(a.lift, w.lift, dt, 190, 15);
        spring(a.lean, w.lean, dt, 120, 16);
        spring(a.squash, a.lift.v * -0.05, dt, 300, 20);
        spring(a.sway, a.lean.v * -0.09 + a.lift.v * 0.03, dt, 130, 9);
        const flap = w.talk && !still ? Math.max(0, Math.sin(time * 19 + Math.sin(time * 7) * 1.6)) : 0;
        spring(a.talk, flap, dt, 900, 50);
        a.nextBlink -= dt;
        if (a.nextBlink < 0) a.nextBlink = 2.2 + ((hash(`${a.name}${Math.floor(time)}`) % 100) / 100) * 3.4;
        const left = a.nextBlink;
        a.blink = left < 0.17 && !still ? Math.sin((left / 0.17) * Math.PI) : 0;
      });
      if (sheet.hopping) {
        sheet.hop += still ? 1 : dt / 0.62;
        sheet.slot.x = lerp(sheet.from, sheet.to, ease(clamp(sheet.hop)));
        if (sheet.hop >= 1) { sheet.hopping = false; sheet.slot.x = sheet.to; shake = 0.5; }
      }
      if (sheet.landing) sheet.show = still ? 1 : Math.min(1, sheet.show + dt / 0.45);
      if (sheet.rising) sheet.raise = still ? 1 : Math.min(1, sheet.raise + dt / 0.75);
      for (let i = burst.length - 1; i >= 0; i--) {
        const p = burst[i];
        p.vy += size * 6 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt * 1.3;
        if (p.life <= 0) burst.splice(i, 1);
      }
      advance(dt);
    }

    function advance(dt) {
      if (!running) return;
      if (typeof waiting === "number") {
        waiting -= dt;
        if (waiting > 0) return;
      } else if (waiting && !waiting.settled) return;
      const next = running.next(waiting && waiting.settled ? waiting.value : undefined);
      if (next.done) running = waiting = null;
      else waiting = next.value;
    }

    // ---- The run ---------------------------------------------------------------

    const say = (a, text) => {
      text = text.replaceAll("@lens", `@${lens.name}`);
      for (const b of actors) b.want.talk = 0;
      if (a) a.want.talk = 1;
      on.say?.(a ? a.name : null, text);
    };
    const hush = () => { for (const a of actors) a.want.talk = 0; };
    const lookAt = (i) => actors.forEach((a, n) => { a.want.look = n === i ? [0, 1] : [Math.sign(i - n) * 0.95, 0.55]; });
    const readFor = (text) => clamp(0.8 + text.length * 0.028, 1.4, 3.1);

    function pass(from, to) {
      sheet.from = from; sheet.to = to; sheet.hop = 0; sheet.hopping = true;
      actors[from].want.lean = Math.sign(to - from) * 0.9;
      on.hop?.(actors[from].name, actors[to].name);
    }

    function* stampOnce(colorValue, apply) {
      if (still) { apply(); yield 0.7; return; }
      const T = 0.3;
      for (let t = 0; t < T; t += 0.016) { forge.hit = easeOut(t / T); yield 0.016; }
      for (let t = 0; t < 0.09; t += 0.016) { forge.hit = 1 - (t / 0.09) ** 2; yield 0.016; }
      forge.hit = 0;
      shake = 1;
      forge.squash.v += 6; atlas.lift.v += 0.9; lens.lift.v += 1.1;
      splash(spots[1], tableY + size * 0.05, colorValue, 13);
      apply();
      yield 0.34;
    }

    function* play(job) {
      const t = script(job);
      const seedInk = hash(job.toLowerCase()) % 3;
      Object.assign(sheet, { job, step: 0, off: 1, raise: 0, rising: false, landing: true, show: 0, hopping: false });
      sheet.slot.x = 0;
      actors.forEach((a) => Object.assign(a.want, { look: null, lift: 0, lean: 0, mood: "idle", talk: 0, act: null }));
      on.start?.(job);
      lookAt(0);
      yield 0.7;

      atlas.want.act = "draw";
      yield 0.9;
      sheet.step = 1;
      yield 0.7;
      atlas.want.act = null;
      say(atlas, t.plan);
      atlas.want.look = [0.9, 0.1];
      yield readFor(t.plan);
      hush();
      pass(0, 1); lookAt(1);
      yield 0.75;
      atlas.want.lean = 0;

      forge.want.act = "stamp";
      yield* stampOnce([INK.pink, INK.sun, INK.aqua][seedInk], () => { sheet.step = 2; });
      yield* stampOnce(INK.yellow, () => { sheet.step = 3; });
      forge.want.act = "ask";
      forge.want.look = [0, -0.5];
      say(forge, t.build);
      yield readFor(t.build);
      hush();

      const gate = { settled: false, value: null };
      on.ask?.({
        who: "forge", command: t.command,
        answer(value) { if (!gate.settled) { gate.value = value; gate.settled = true; } },
      });
      atlas.want.look = [0.4, -0.6]; lens.want.look = [-0.4, -0.6];
      const answer = yield gate;
      forge.want.act = null;
      if (answer === "allow") {
        forge.want.lift = 0.5;
        yield 0.25;
        forge.want.lift = 0;
        forge.want.act = "stamp";
        yield* stampOnce(KEY, () => { sheet.step = 4; });
      } else {
        forge.want.act = "stamp";
        yield* stampOnce(KEY, () => { sheet.step = 4; });
      }
      const line = (key) => (answer === "allow" ? t[key] : t[`${key}No`]);
      const told = line("ran");
      say(forge, told);
      forge.want.act = null;
      forge.want.look = [0.9, 0.1];
      yield readFor(told);
      hush();
      pass(1, 2); lookAt(2);
      yield 0.75;
      forge.want.lean = 0;

      for (const x of [-0.9, 0.9, -0.5]) { lens.want.look = [x, 1]; lens.want.lean = x * 0.5; yield 0.42; }
      lens.want.lean = 0;
      const note = line("note");
      say(lens, note);
      lens.want.look = [-0.9, 0.2];
      yield readFor(note);
      hush();
      pass(2, 1); lookAt(1);
      yield 0.75;
      lens.want.lean = 0;

      forge.want.lean = -0.4;
      for (let s = still ? 1 : 0; s < 1; s += 0.04) { sheet.off = 1 - ease(s); yield 0.02; }
      sheet.off = 0; forge.want.lean = 0;
      say(forge, line("done"));
      yield 1.5;
      hush();
      pass(1, 2); lookAt(2);
      yield 0.95;
      forge.want.lean = 0;
      lens.want.mood = "happy"; lens.want.lift = 0.5;
      const end = line("end");
      say(lens, end);
      yield 0.3;
      lens.want.lift = 0;
      yield readFor(end) - 0.4;
      hush();

      sheet.rising = true;
      forge.want.lift = 0.72; forge.want.look = [0, -0.2];
      atlas.want.mood = lens.want.mood = "happy";
      atlas.want.act = lens.want.act = "wave";
      atlas.want.lift = lens.want.lift = 0.3;
      yield 0.4;
      splash(spots[1], tableY - size * 0.5, INK.yellow, 16);
      splash(spots[1], tableY - size * 0.5, INK.aqua, 16);
      on.done?.({ job, approved: answer === "allow" });
      yield 0.5;
      atlas.want.lift = lens.want.lift = 0;
      yield 2.2;
      atlas.want.act = lens.want.act = null;
      forge.want.look = atlas.want.look = lens.want.look = null;
      say(null, "");
    }

    return {
      resize, update, draw,
      run(job) { running = play(job); waiting = null; },
      look(p) { pointer = p; },
      busy: () => Boolean(running),
      /** Swaps the bot who checks the work for one the visitor made. */
      cast(handle) {
        names[2] = lens.name = handle;
        const bot = press.bot(handle);
        // A pink or yellow bot would sink into the backdrop, so it gets a sliver of bare paper round it.
        lens.bot = [INK.pink, INK.sun].includes(bot.ink) ? { ...bot, art: new Map(), rim: true } : bot;
      },
      crew: () => [...names],
      anchor(name) { const i = names.indexOf(name); return { x: spots[i], y: tableY - size * 0.9, size }; },
      jobFor: script,
      /** Back to a blank sheet. `drop` lets the paper fall in rather than just be there. */
      idle(drop) {
        running = waiting = null;
        Object.assign(sheet, { job: "", step: 0, off: 1, show: drop && !still ? 0 : 1, landing: true, raise: 0, rising: false, hopping: false });
        sheet.slot.x = 0;
        actors.forEach((a) => Object.assign(a.want, { look: null, lift: 0, lean: 0, mood: "idle", talk: 0, act: null }));
      },
      settle(n = 90) { for (let i = 0; i < n; i++) update(1 / 60); },
    };
  }

  window.CrewStage = { createStage, script };
})();
