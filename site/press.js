/*
 * The press: everything the print shop draws on canvas.
 *
 * Bots are drawn from the same face trees the app uses (faces.js), so a handle
 * looks the same here as it does in Crewbase. Nothing in this file touches the
 * page, which lets it run anywhere there is a 2D canvas.
 */
(() => {
  "use strict";

  // Safari 15 and Firefox before 112 have no roundRect.
  const proto = window.CanvasRenderingContext2D?.prototype;
  if (proto && !proto.roundRect) proto.roundRect = function (x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    this.moveTo(x + r, y);
    this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r);
    this.closePath();
  };

  const KEY = "#17181F";
  const PAPER = "#F7F6F2";
  const INK = {
    pink: "#FF48B0", blue: "#3D6FE0", sun: "#FFB511", orange: "#FF6C2F",
    aqua: "#5EC8E5", mint: "#82D8B5", red: "#F15060", yellow: "#FFE14A",
    // What you get when two drums overlap on paper.
    flame: "#FF330C", violet: "#3D1F9B", night: "#24115F",
  };
  const TYPE = '"Dela Gothic One", "Arial Black", Impact, sans-serif';
  const TAU = Math.PI * 2;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  const easeOut = (t) => 1 - (1 - t) ** 3;

  function hash(text) {
    let h = 2166136261;
    for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
    h ^= h >>> 15;
    h = Math.imul(h, 2246822519);
    return (h ^ (h >>> 13)) >>> 0;
  }
  function random(seed) {
    let s = seed || 1;
    return () => {
      s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
  }

  function createPress({ makeCanvas, Path2D, faces }) {
    const paths = new Map();
    const pathOf = (d) => {
      let p = paths.get(d);
      if (!p) paths.set(d, (p = new Path2D(d)));
      return p;
    };

    // ---- Riso texture ------------------------------------------------------

    let grainTile = null;
    function grain(ctx, w, h, amount = 1) {
      if (!grainTile) {
        grainTile = makeCanvas(256, 256);
        const g = grainTile.getContext("2d");
        const r = random(7);
        for (let i = 0; i < 1500; i++) {
          g.fillStyle = r() < 0.72 ? "rgba(255,255,255,.34)" : "rgba(23,24,31,.13)";
          const s = 0.5 + r() * r() * 1.5;
          g.fillRect(r() * 256, r() * 256, s, s);
        }
      }
      ctx.save();
      ctx.globalAlpha = amount;
      ctx.fillStyle = ctx.createPattern(grainTile, "repeat");
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    /** A dot screen whose dots grow with `tone(x, y)` (0 to 1). */
    function halftone(ctx, x, y, w, h, pitch, angle, tone) {
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const reach = Math.hypot(w, h) / 2;
      const n = Math.ceil(reach / pitch);
      const cx = x + w / 2, cy = y + h / 2;
      ctx.beginPath();
      for (let i = -n; i <= n; i++) {
        for (let j = -n; j <= n; j++) {
          const px = cx + (i * cos - j * sin) * pitch;
          const py = cy + (i * sin + j * cos) * pitch;
          if (px < x - pitch || px > x + w + pitch || py < y - pitch || py > y + h + pitch) continue;
          const r = pitch * 0.72 * Math.sqrt(clamp(tone(px, py)));
          if (r < pitch * 0.08) continue;
          ctx.moveTo(px + r, py);
          ctx.arc(px, py, r, 0, TAU);
        }
      }
      ctx.fill();
    }

    // ---- Bots --------------------------------------------------------------

    let uid = 0;
    const bots = new Map();
    /** A bot, by handle. Same handle, same face, here and in the app. */
    function bot(handle) {
      let b = bots.get(handle);
      if (b) return b;
      const spec = faces.faceFromSeed(handle);
      const geo = faces.bodyGeometry(spec.shape);
      const ink = faces.INKS[spec.ink].hex;
      const inkB = faces.INKS[spec.inkB].hex;
      b = { handle, spec, geo, ink, inkB, tree: faces.renderFace(spec, { size: 200, uid: `p${uid++}` }), art: new Map() };
      if (bots.size > 60) bots.delete(bots.keys().next().value);
      bots.set(handle, b);
      return b;
    }

    const color = (b, v) => (v === "var(--face-ink)" ? b.ink : v === "var(--face-ink-b)" ? b.inkB : v);

    /** Draws one node of a face tree. `hook` can move or skip a group by class. */
    function drawNode(ctx, b, node, hook, inherited) {
      const [tag, a, ...children] = node;
      if (tag === "defs" || a["clip-path"]) return;
      const cls = a.class || "";
      ctx.save();
      if (hook && cls && hook(cls, ctx) === false) return ctx.restore();
      const paint = { ...inherited, ...a };
      if (a.opacity) ctx.globalAlpha *= a.opacity;
      const move = /translate\(([\d.-]+) ([\d.-]+)\)/.exec(a.transform || "");
      if (move) ctx.translate(+move[1], +move[2]);
      if (tag === "path" || tag === "circle" || tag === "ellipse") {
        let p = null;
        if (tag === "path") p = pathOf(a.d);
        else {
          ctx.beginPath();
          ctx.ellipse(a.cx, a.cy, a.rx ?? a.r, a.ry ?? a.r, 0, 0, TAU);
        }
        if (paint.fill !== "none") {
          ctx.fillStyle = color(b, paint.fill || KEY);
          p ? ctx.fill(p) : ctx.fill();
        }
        if (paint.stroke) {
          ctx.strokeStyle = color(b, paint.stroke);
          ctx.lineWidth = +paint["stroke-width"] || 1;
          ctx.lineCap = paint["stroke-linecap"] || "butt";
          ctx.lineJoin = paint["stroke-linejoin"] || "miter";
          p ? ctx.stroke(p) : ctx.stroke();
        }
      }
      const pass = { fill: paint.fill, stroke: paint.stroke, "stroke-width": paint["stroke-width"], "stroke-linecap": paint["stroke-linecap"] };
      for (const child of children) drawNode(ctx, b, child, hook, pass);
      ctx.restore();
    }

    const PAD = 18;
    /** The body with its second plate, dot shading and ink flecks, cached per size. */
    function bodyArt(b, size) {
      const px = Math.max(48, Math.ceil(size / 48) * 48);
      let art = b.art.get(px);
      if (art) return art;
      const k = px / 100;
      const side = Math.ceil((100 + PAD * 2) * k);
      art = makeCanvas(side, side);
      const c = art.getContext("2d");
      c.scale(k, k);
      c.translate(PAD, PAD);
      const { geo } = b;
      const body = pathOf(geo.path);
      if (b.rim) {
        c.strokeStyle = PAPER;
        c.lineWidth = 5;
        c.lineJoin = "round";
        c.stroke(body);
        c.save(); c.translate(3.9, 3.2); c.stroke(body); c.restore();
      }
      c.save();
      c.translate(3.9, 3.2);
      c.fillStyle = b.inkB;
      c.fill(body);
      c.restore();
      c.fillStyle = b.ink;
      c.fill(body);
      c.save();
      c.clip(body);
      c.fillStyle = KEY;
      c.globalAlpha = 0.3;
      const w = geo.right - geo.left, h = geo.bottom - geo.top;
      halftone(c, geo.left, geo.top, w, h, px > 260 ? 2.5 : 3.3, 0.38, (x, y) => ((x - geo.left) / w) * 0.42 + ((y - geo.top) / h) * 0.72 - 0.52);
      c.globalAlpha = 0.6;
      c.strokeStyle = "#fff";
      c.lineWidth = 3;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(geo.left + 8, geo.top + 17);
      c.quadraticCurveTo(geo.left + 12, geo.top + 7, geo.cx - 7, geo.top + 5.5);
      c.stroke();
      c.restore();
      const r = random(hash(b.handle));
      c.globalCompositeOperation = "destination-out";
      for (let i = 0; i < 90; i++) {
        c.globalAlpha = 0.25 + r() * 0.5;
        c.beginPath();
        c.arc(r() * 104, 14 + r() * 90, 0.12 + r() * r() * 0.42, 0, TAU);
        c.fill();
      }
      if (b.art.size > 4) b.art.clear();
      b.art.set(px, art);
      return art;
    }

    /** An arm and its hand. With no bend, only the hand. */
    function limb(ctx, b, x0, y0, x1, y1, bend, hold) {
      const mx = (x0 + x1) / 2 + bend, my = (y0 + y1) / 2 + Math.abs(bend) * 0.5;
      ctx.lineCap = "round";
      ctx.strokeStyle = KEY;
      if (bend) {
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(mx, my, x1, y1);
        ctx.stroke();
      }
      ctx.fillStyle = b.ink;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      if (hold) ctx.roundRect(x1 - 6, y1 - 4.6, 12, 9.6, 4.4);
      else ctx.arc(x1, y1, 5.4, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }

    const REST = { look: [0, 0], blink: 0, mood: "idle", talk: 0, sx: 1, sy: 1, rot: 0, sway: 0, hands: null, eye: 1 };

    /**
     * Draws a bot standing on (x, y), `size` pixels for its 100-unit box.
     * pose: look [-1..1, -1..1], blink 0..1, mood idle|happy|sleep|fail,
     * talk 0..1, sx/sy squash, rot lean, sway accessory, eye pupil zoom,
     * hands [[x, y, hold?], [x, y, hold?]] in body units.
     */
    function drawBot(ctx, b, x, y, size, pose) {
      const p = { ...REST, ...pose };
      const { geo } = b;
      const k = size / 100;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(p.rot);
      ctx.scale(k * p.sx, k * p.sy);
      ctx.translate(-geo.cx, -geo.bottom);

      const mood = p.mood;
      const eyeY = geo.cy - 4;
      const hook = (cls, c) => {
        if (cls.includes("face-acc")) {
          c.translate(geo.cx, geo.top + 4);
          c.rotate(p.sway);
          c.translate(-geo.cx, -geo.top - 4);
        } else if (cls === "face-plate" || cls === "face-fill" || cls === "face-thought") return false;
        else if (cls === "face-eyes-open") {
          if (mood !== "idle") return false;
          c.translate(geo.cx, eyeY);
          c.scale(1, Math.max(0.07, 1 - p.blink));
          c.translate(-geo.cx, -eyeY);
        } else if (cls === "face-look") c.translate(p.look[0] * 3.4, p.look[1] * 3);
        else if (cls === "face-eyes-happy") return mood === "happy";
        else if (cls === "face-eyes-closed") return mood === "sleep";
        else if (cls === "face-eyes-failed") return mood === "fail";
        else if (cls === "face-mouth-rest") return p.talk <= 0.04;
        else if (cls === "face-mouth-talk") {
          if (p.talk <= 0.04) return false;
          c.translate(geo.cx, geo.cy + 12);
          c.scale(0.8 + p.talk * 0.35, 0.25 + p.talk * 0.95);
          c.translate(-geo.cx, -geo.cy - 12);
        }
        return true;
      };
      const rig = b.tree.find((n) => Array.isArray(n) && n[1]?.class === "face-rig");
      const [, , ...parts] = rig;
      const body = parts.find((n) => n[1].class === "face-body");
      for (const part of parts) if (part !== body) drawNode(ctx, b, part, hook);
      const art = bodyArt(b, size * (ctx.pixelScale || 1));
      ctx.drawImage(art, -PAD, -PAD, 100 + PAD * 2, 100 + PAD * 2);
      for (const child of body.slice(2)) drawNode(ctx, b, child, hook);
      if (p.hands) {
        const [l, r] = p.hands;
        const ay = geo.cy + 11;
        if (l) limb(ctx, b, geo.left + 5, ay, l[0], l[1], -6, l[2]);
        if (r) limb(ctx, b, geo.right - 5, ay, r[0], r[1], 6, r[2]);
      }
      ctx.restore();
    }

    // ---- Posters -----------------------------------------------------------

    const SCHEMES = [
      { flood: INK.pink, shape: INK.sun },
      { flood: INK.sun, shape: INK.pink },
      { flood: INK.aqua, shape: INK.yellow },
      { flood: INK.mint, shape: INK.aqua },
      { flood: INK.orange, shape: INK.pink },
      { flood: INK.yellow, shape: INK.aqua },
    ];

    /** Biggest size at which the words fit the box, and the lines at that size. */
    function fitType(ctx, text, w, h, max) {
      const words = String(text).trim().split(/\s+/);
      const size0 = Math.floor(max);
      for (let size = size0; size > 8; size -= Math.max(1, Math.floor(size / 28))) {
        ctx.font = `${size}px ${TYPE}`;
        if (words.some((word) => ctx.measureText(word).width > w)) continue;
        const lines = [];
        let line = "";
        for (const word of words) {
          const next = line ? `${line} ${word}` : word;
          if (ctx.measureText(next).width <= w) line = next;
          else { lines.push(line); line = word; }
        }
        lines.push(line);
        if (lines.length * size * 1.04 <= h) return { size, lines };
      }
      return { size: 9, lines: [words.join(" ")] };
    }

    function regMark(ctx, x, y, r) {
      ctx.beginPath();
      ctx.arc(x, y, r * 0.6, 0, TAU);
      ctx.moveTo(x - r, y); ctx.lineTo(x + r, y);
      ctx.moveTo(x, y - r); ctx.lineTo(x, y + r);
      ctx.stroke();
    }

    /**
     * A job, printed. `step` is how far it has got: 0 blank, 1 planned,
     * 2 first ink, 3 second ink, 4 key. `off` is how crooked the second and
     * key plates are, from 0 (in register) to 1.
     */
    function drawPoster(ctx, w, h, { job, crew = ["atlas", "forge", "lens"], step = 4, off = 0, credit = "" }) {
      const seed = hash(job.toLowerCase());
      const scheme = SCHEMES[seed % SCHEMES.length];
      const layout = (seed >>> 5) % 3;
      const m = w * 0.055;
      const foot = h * 0.085;
      const iw = w - m * 2, ih = h - m - foot;
      ctx.save();
      ctx.fillStyle = PAPER;
      ctx.fillRect(0, 0, w, h);

      const sunX = m + iw * [0.5, 0.74, 0.3][layout];
      const sunY = m + ih * [0.72, 0.62, 0.66][layout];
      const sunR = iw * [0.47, 0.42, 0.52][layout];
      const tw = iw - m * 1.5;
      const th = ih * 0.47;

      if (step >= 1 && step < 4) {
        ctx.save();
        ctx.strokeStyle = INK.blue;
        ctx.lineWidth = Math.max(1, w * 0.006);
        ctx.setLineDash([w * 0.022, w * 0.016]);
        ctx.strokeRect(m, m, iw, ih);
        ctx.strokeRect(m * 1.75, m * 1.75, tw, th * 0.86);
        ctx.beginPath();
        ctx.arc(sunX, sunY, sunR, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
      const inside = () => { ctx.beginPath(); ctx.rect(m, m, iw, ih); ctx.clip(); };
      if (step >= 2) {
        ctx.fillStyle = scheme.flood;
        ctx.fillRect(m, m, iw, ih);
      }
      if (step >= 3) {
        ctx.save();
        ctx.translate(off * w * 0.05, off * -w * 0.035);
        ctx.rotate(off * 0.05);
        inside();
        ctx.globalCompositeOperation = "multiply";
        ctx.fillStyle = scheme.shape;
        ctx.beginPath();
        ctx.arc(sunX, sunY, sunR, 0, TAU);
        ctx.fill();
        halftone(ctx, m, m + ih * 0.55, iw, ih * 0.45, w * 0.021, 0.5, (_, y) => (y - m - ih * 0.6) / (ih * 0.62));
        ctx.globalCompositeOperation = "source-over";
        const base = m + ih;
        const s = iw;
        const [a, f, l] = crew.map(bot);
        if (layout === 0) {
          drawBot(ctx, a, m + iw * 0.17, base + s * 0.12, s * 0.62, { look: [0.7, -0.6], hands: null, rot: -0.05 });
          drawBot(ctx, l, m + iw * 0.84, base + s * 0.12, s * 0.62, { look: [-0.6, -0.6], rot: 0.05 });
          drawBot(ctx, f, m + iw * 0.5, base + s * 0.1, s * 0.72, { look: [0, -0.8] });
        } else if (layout === 1) {
          const big = [a, f, l][(seed >>> 9) % 3];
          const [p, q] = [a, f, l].filter((b) => b !== big);
          drawBot(ctx, big, m + iw * 0.6, base + s * 0.3, s * 1.06, { look: [-0.7, -0.7] });
          drawBot(ctx, p, m + iw * 0.14, base + s * 0.03, s * 0.36, { look: [0.8, -0.4] });
          drawBot(ctx, q, m + iw * 0.36, base + s * 0.08, s * 0.36, { look: [0.5, -0.8], mood: "happy" });
        } else {
          drawBot(ctx, a, m + iw * 0.68, base + s * 0.05, s * 0.5, { look: [-0.7, -0.3], rot: 0.04 });
          drawBot(ctx, f, m + iw * 0.28, base + s * 0.05, s * 0.58, { look: [0.5, -0.8], rot: -0.03 });
          drawBot(ctx, l, m + iw * 0.45, base - s * 0.335, s * 0.4, { look: [-0.4, -0.4], rot: -0.07 });
        }
        ctx.restore();
      }
      if (step >= 4) {
        ctx.save();
        ctx.translate(-off * w * 0.03, off * w * 0.028);
        ctx.rotate(-off * 0.03);
        const { size, lines } = fitType(ctx, job, tw, th, h * 0.2);
        ctx.font = `${size}px ${TYPE}`;
        ctx.textBaseline = "alphabetic";
        ctx.fillStyle = KEY;
        lines.forEach((line, i) => ctx.fillText(line, m * 1.7, m * 1.5 + size * (0.95 + i * 1.04)));
        ctx.restore();
      }
      if (step >= 1) {
        const fy = m + ih + (foot * 0.5);
        ctx.strokeStyle = KEY;
        ctx.lineWidth = Math.max(0.8, w * 0.0022);
        regMark(ctx, w - m * 1.35, fy, w * 0.014);
        if (step >= 2) {
          const d = w * 0.02;
          [scheme.flood, scheme.shape, KEY].forEach((c, i) => {
            if (i + 2 > step) return;
            ctx.fillStyle = c;
            ctx.fillRect(w - m * 2.3 - d * (i + 1), fy - d / 2, d, d);
          });
        }
        if (step >= 4 && credit) {
          ctx.fillStyle = KEY;
          ctx.font = `500 ${w * 0.0235}px "Atkinson Hyperlegible Next", Verdana, sans-serif`;
          ctx.textBaseline = "middle";
          ctx.fillText(credit, m, fy, iw * 0.78);
        }
      }
      grain(ctx, w, h, 0.9);
      ctx.restore();
    }

    return { bot, drawBot, drawPoster, halftone, grain, fitType, limb, regMark, makeCanvas };
  }

  window.CrewPress = { createPress, KEY, PAPER, INK, TYPE, TAU, clamp, lerp, ease, easeOut, hash, random };
})();
