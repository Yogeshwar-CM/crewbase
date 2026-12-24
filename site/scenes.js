/*
 * Two quieter scenes: the night shift, driven by a clock you can drag, and the
 * crew photo at the foot of the page.
 */
(() => {
  "use strict";

  const { INK, KEY, PAPER, TAU, TYPE, clamp, lerp, ease, hash } = window.CrewPress;

  const NIGHT_FROM = 21 * 60;
  const NIGHT_LENGTH = 13 * 60;

  /** Routines the night scene runs. `at` is minutes after 21:00. */
  const ROUTINES = [
    { bot: "forge", at: 5 * 60, takes: 50, job: "Try the dependency updates" },
    { bot: "lens", at: 8 * 60 + 30, takes: 45, job: "Review yesterday's commits" },
    { bot: "atlas", at: 12 * 60, takes: 30, job: "Morning brief" },
  ];

  function clock(t) {
    const m = (NIGHT_FROM + Math.round(t)) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  }

  function createNight({ press, still = false }) {
    const order = ["atlas", "forge", "lens"];
    const crew = order.map((name) => ({ name, bot: press.bot(name), routine: ROUTINES.find((r) => r.bot === name), awake: 0 }));
    let W = 1200, H = 460, scale = 1, sky = null, skyKey = "", size = 240, tableY = 380, spots = [];
    const sheets = new Map();

    function resize(w, h, dpr) {
      W = w; H = h; scale = dpr;
      size = Math.min(H * 0.56, W / 2.9);
      tableY = H - size * 0.27;
      const gap = Math.min(size * 1.22, W * 0.345);
      const mid = W > 900 ? W * 0.58 : W / 2;
      spots = [mid - gap, mid, mid + gap];
      skyKey = "";
      sheets.clear();
    }

    /** Night is violet stock; dawn arrives as a pink dot screen that closes up. */
    function paintSky(t) {
      const dawn = clamp((t - 7.6 * 60) / (3.6 * 60));
      const step = Math.round(dawn * 48);
      const key = `${step}|${W}|${H}|${scale}`;
      if (key === skyKey) return;
      skyKey = key;
      if (!sky || sky.width !== Math.ceil(W * scale) || sky.height !== Math.ceil(H * scale)) sky = press.makeCanvas(Math.ceil(W * scale), Math.ceil(H * scale));
      const c = sky.getContext("2d");
      c.setTransform(scale, 0, 0, scale, 0, 0);
      c.fillStyle = INK.night;
      c.fillRect(0, 0, W, H);
      const d = step / 48;
      if (d > 0) {
        c.fillStyle = INK.pink;
        press.halftone(c, 0, 0, W, tableY + 6, clamp(W / 84, 9, 17), 0.42, (x, y) => clamp(d * 2.5 - (1 - y / tableY) * 1.35));
      }
      press.grain(c, W, tableY, 0.5);
      const fade = c.createLinearGradient(0, 0, 0, 80);
      fade.addColorStop(0, INK.night);
      fade.addColorStop(1, "rgba(36,17,95,0)");
      if (d < 0.5) { c.fillStyle = fade; c.fillRect(0, 0, W, 80); }
    }

    function disc(c, t) {
      // Moon sets on the left while the sun comes up on the right.
      const R = size * 0.34;
      const draw = (x, y, fill, cut) => {
        c.fillStyle = PAPER;
        c.beginPath(); c.arc(x + 4, y - 3, R, 0, TAU); c.fill();
        c.fillStyle = fill;
        c.beginPath(); c.arc(x, y, R, 0, TAU); c.fill();
        if (cut) {
          c.fillStyle = "rgba(255,108,47,.5)";
          for (const [a, b, r] of [[-0.35, -0.2, 0.2], [0.28, 0.3, 0.26], [0.2, -0.45, 0.12]]) { c.beginPath(); c.arc(x + a * R, y + b * R, r * R, 0, TAU); c.fill(); }
        }
      };
      c.save();
      c.beginPath(); c.rect(0, 0, W, tableY); c.clip();
      const m = t / (9.5 * 60);
      if (m < 1.3) draw(lerp(W * 0.3, W * 0.04, m), H * 0.24 + m * m * tableY * 0.95, INK.yellow, true);
      const s = clamp((t - 9 * 60) / (4 * 60));
      if (s > 0) draw(lerp(W * 0.99, W * 0.86, s), tableY + R - ease(s) * (tableY - H * 0.24 + R), INK.sun, false);
      c.restore();
    }

    function sheet(i) {
      const px = Math.round(size * 0.5 * scale);
      const key = `${i}|${px}`;
      if (!sheets.has(key)) {
        const art = press.makeCanvas(px, Math.round((px * 4) / 3));
        press.drawPoster(art.getContext("2d"), art.width, art.height, { job: crew[i].routine.job });
        sheets.set(key, art);
      }
      return sheets.get(key);
    }

    function draw(ctx, t, time) {
      paintSky(t);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(sky, 0, 0);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.pixelScale = scale;
      disc(ctx, t);

      const hands = [];
      crew.forEach((a, i) => {
        const { at, takes } = a.routine;
        const working = t >= at && t < at + takes;
        const morning = t > 12 * 60 + 32;
        const awake = working || morning;
        const beat = still ? 0 : time;
        const hop = working ? Math.abs(Math.sin(beat * 6.5 + i)) : 0;
        const breathe = still ? 0 : Math.sin(beat * (awake ? 2 : 1.1) + i * 2) * (awake ? 0.012 : 0.022);
        const slump = awake ? 0 : 0.06;
        const x = spots[i], y = tableY + size * 0.03 - hop * size * 0.05;
        const { geo } = a.bot;
        press.drawBot(ctx, a.bot, x, y, size, {
          mood: awake ? (morning && !working ? "happy" : "idle") : "sleep",
          look: working ? [Math.sin(beat * 3) * 0.5, 1] : [-0.6, 0.2],
          sx: 1 + slump - breathe, sy: 1 - slump + breathe, sway: Math.sin(beat * 1.3 + i) * (awake ? 0.05 : 0.02),
          rot: awake ? 0 : (i - 1) * 0.05 + 0.02,
        });
        hands.push({ a, x, y, geo, working, hop, beat });
        if (!awake) {
          ctx.fillStyle = PAPER;
          for (let z = 0; z < 3; z++) {
            const p = still ? z / 3 + 0.15 : (beat * 0.22 + z / 3 + i * 0.21) % 1;
            ctx.globalAlpha = Math.sin(p * Math.PI);
            ctx.font = `${size * (0.06 + p * 0.09)}px ${TYPE}`;
            ctx.fillText("z", x + size * (0.3 + p * 0.16), tableY - size * (0.66 + p * 0.36));
          }
          ctx.globalAlpha = 1;
        }
      });

      ctx.fillStyle = INK.violet;
      ctx.fillRect(0, tableY, W, H - tableY);
      ctx.fillStyle = "#5A35C9";
      ctx.fillRect(0, tableY, W, 5);
      const k = size / 100;
      for (const h of hands) {
        ctx.save();
        ctx.translate(h.x, tableY + size * 0.03);
        ctx.scale(k, k);
        ctx.translate(-h.geo.cx, -h.geo.bottom);
        const ay = h.geo.cy + 13, rest = h.geo.bottom + 2;
        const tap = h.working && !still ? Math.sin(h.beat * 13) * 3 : 0;
        const inward = h.working ? 14 : 0;
        press.limb(ctx, h.a.bot, h.geo.left + 4, ay, h.geo.left - 6 + inward, rest + Math.max(0, tap), -7, true);
        press.limb(ctx, h.a.bot, h.geo.right - 4, ay, h.geo.right + 6 - inward, rest + Math.max(0, -tap), 7, true);
        ctx.restore();
      }
      crew.forEach((a, i) => {
        const { at, takes } = a.routine;
        const out = clamp((t - at) / takes);
        if (out <= 0) return;
        const w = size * 0.44, full = ((w * 4) / 3) * 0.32;
        ctx.save();
        ctx.translate(spots[i], tableY + size * 0.225);
        ctx.transform(1, 0, -0.42, 1, 0, 0);
        ctx.beginPath(); ctx.rect(-w, -full * out, w * 2, full * out + 8); ctx.clip();
        ctx.fillStyle = "rgba(23,24,31,.35)";
        ctx.fillRect(-w / 2 + 6, -full + 5, w, full);
        ctx.drawImage(sheet(i), -w / 2, -full, w, full);
        ctx.restore();
      });
      ctx.restore();
    }

    /** What is going on at `t`, in words. */
    function describe(t) {
      const active = crew.find((a) => t >= a.routine.at && t < a.routine.at + a.routine.takes);
      const done = crew.filter((a) => t >= a.routine.at + a.routine.takes).length;
      if (active) return { forge: "Forge is up, trying the dependency updates on a branch.", lens: "Lens is up, reading yesterday's commits.", atlas: "Atlas is up, writing your morning brief." }[active.name];
      if (done === 3) return "Three sheets on the table. You were asleep for two of them.";
      if (done === 2) return "Two sheets on the table. Atlas writes the brief at 09:00.";
      if (done === 1) return "One sheet on the table. Lens is next, at 05:30.";
      return "Everyone's asleep. Forge has an alarm set for 02:00.";
    }

    return { resize, draw, describe };
  }

  // ---- Crew photo -------------------------------------------------------------

  const CAST = ["scout", "mango", "tilda", "quill", "wren", "remy", "biscuit", "ada", "otto", "pixel", "bolt", "iris", "pip", "juno"];

  function createPhoto({ press, still = false }) {
    let W = 1200, H = 480, scale = 1;
    let hire = "scout";
    let pointer = null;

    function resize(w, h, dpr) { W = w; H = h; scale = dpr; }

    function draw(ctx, time) {
      ctx.save();
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.pixelScale = scale;
      ctx.clearRect(0, 0, W, H);
      const cast = CAST.filter((n) => n !== hire);
      const s = Math.min(H * 0.56, Math.max(W / 6.4, 118));
      const place = (name, x, y, size, i) => {
        const bot = press.bot(name);
        const b = still ? 0 : Math.sin(time * 1.7 + (hash(name) % 60) / 10);
        let look = [Math.sin(time * 0.4 + i) * 0.4, 0];
        if (pointer) {
          const dx = pointer.x - x, dy = pointer.y - (y - size * 0.5), d = Math.hypot(dx, dy) || 1;
          look = [(dx / d) * Math.min(1, d / 160), (dy / d) * Math.min(1, d / 160)];
        }
        const near = pointer && Math.hypot(pointer.x - x, pointer.y - (y - size * 0.4)) < size * 0.42;
        const cycle = (time * 0.24 + (hash(name) % 97) / 97) % 1;
        press.drawBot(ctx, bot, x, y - (near && !still ? Math.abs(Math.sin(time * 7)) * size * 0.07 : 0), size, {
          look, mood: near ? "happy" : "idle", blink: cycle < 0.035 && !still ? Math.sin((cycle / 0.035) * Math.PI) : 0,
          sx: 1 - b * 0.008, sy: 1 + b * 0.012, sway: b * 0.05,
        });
      };
      const back = Math.ceil(W / (s * 0.82)) + 1;
      for (let i = 0; i < back; i++) place(cast[i % cast.length], (i - 0.1) * s * 0.82, H * 0.76 + ((i * 37) % 5) * s * 0.018, s * 0.92, i);
      const front = Math.ceil(W / (s * 0.98)) + 1;
      const mid = Math.floor(front / 2);
      const lead = { [mid - 1]: "atlas", [mid + 1]: "lens", [mid + 2]: "forge" };
      const x0 = W / 2 - mid * s * 0.98;
      for (let i = 0; i < front; i++) {
        if (i === mid) continue;
        place(lead[i] || cast[(i + 7) % cast.length], x0 + i * s * 0.98, H + s * 0.1, s * 1.04, i);
      }
      place(hire, W / 2, H + s * 0.08, s * 1.42, 99);
      ctx.restore();
    }

    return { resize, draw, setHire(name) { hire = name || "scout"; }, look(p) { pointer = p; } };
  }

  window.CrewScenes = { createNight, createPhoto, clock, ROUTINES, NIGHT_LENGTH };
})();
