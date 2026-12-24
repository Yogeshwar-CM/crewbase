(() => {
"use strict";
/**
 * Ink crew faces: deterministic, riso-print style characters for bots.
 *
 * A face is a small spec (shape, two inks, eyes, mouth, accessory) that is
 * stored in `bot.emoji` as `face:<shape>.<ink>.<inkB>.<eyes>.<mouth>.<acc>`.
 * The renderer returns a framework-free element tree so the same code draws
 * faces in the React app and on the static landing page.
 */
/** Riso drum colors. Body ink comes from here; the offset plate uses a second ink. */
const INKS = [
    { name: "Fluorescent pink", hex: "#FF48B0" },
    { name: "Blue", hex: "#3D6FE0" },
    { name: "Sunflower", hex: "#FFB511" },
    { name: "Green", hex: "#00A95C" },
    { name: "Orange", hex: "#FF6C2F" },
    { name: "Aqua", hex: "#5EC8E5" },
    { name: "Purple", hex: "#8F6BD8" },
    { name: "Bright red", hex: "#F15060" },
    { name: "Teal", hex: "#00A3A8" },
    { name: "Yellow", hex: "#FFE14A" },
    { name: "Mint", hex: "#82D8B5" },
    { name: "Lilac", hex: "#C9A3F0" },
];
const SHAPES = ["Pebble", "Squircle", "Onigiri", "Flower", "Gear", "Tall", "Bun", "Ghost"];
const EYES = ["Dots", "Big", "Ovals", "Cyclops", "Sleepy", "Specs"];
const MOUTHS = ["Smile", "Oh", "Flat", "Cat", "Grin", "None"];
const ACCESSORIES = ["None", "Antenna", "Sprout", "Horns", "Ears", "Halo", "Tuft"];
const KEY = "#17181F";
const PAPER = "#FFFFFF";
// ---------------------------------------------------------------------------
// Seeding and encoding
// ---------------------------------------------------------------------------
function hash(seed) {
    const clean = (seed || "bot").trim().toLowerCase();
    let h = 2166136261;
    for (let i = 0; i < clean.length; i++) {
        h = Math.imul(h ^ clean.charCodeAt(i), 16777619);
    }
    h ^= h >>> 15;
    h = Math.imul(h, 2246822519);
    h ^= h >>> 13;
    return h >>> 0;
}
function rng(seed) {
    let s = seed || 1;
    return () => {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        return (s >>> 0) / 4294967296;
    };
}
/** Pick an offset ink that reads well against the body ink. */
function partnerInk(ink, roll) {
    const candidates = INKS.map((_, i) => i).filter((i) => i !== ink);
    const preferred = candidates.filter((i) => hueDistance(INKS[i].hex, INKS[ink].hex) > 70);
    const pool = preferred.length ? preferred : candidates;
    return pool[Math.floor(roll * pool.length) % pool.length];
}
function hueOf(hex) {
    const n = Number.parseInt(hex.slice(1), 16);
    const r = ((n >> 16) & 255) / 255;
    const g = ((n >> 8) & 255) / 255;
    const b = (n & 255) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    if (d === 0)
        return 0;
    let h;
    if (max === r)
        h = ((g - b) / d) % 6;
    else if (max === g)
        h = (b - r) / d + 2;
    else
        h = (r - g) / d + 4;
    return (h * 60 + 360) % 360;
}
function hueDistance(a, b) {
    const d = Math.abs(hueOf(a) - hueOf(b));
    return Math.min(d, 360 - d);
}
function faceFromSeed(seed) {
    const r = rng(hash(seed));
    const ink = Math.floor(r() * INKS.length);
    return {
        shape: Math.floor(r() * SHAPES.length),
        ink,
        inkB: partnerInk(ink, r()),
        eyes: Math.floor(r() * EYES.length),
        mouth: Math.floor(r() * MOUTHS.length),
        acc: Math.floor(r() * ACCESSORIES.length),
    };
}
function randomFace() {
    return faceFromSeed(Math.random().toString(36).slice(2));
}
function encodeFace(spec) {
    return `face:${spec.shape}.${spec.ink}.${spec.inkB}.${spec.eyes}.${spec.mouth}.${spec.acc}`;
}
const FACE_RE = /^face:(\d+)\.(\d+)\.(\d+)\.(\d+)\.(\d+)\.(\d+)$/;
const HUE_RE = /^hue:(-?\d+(?:\.\d+)?)$/i;
function clampIndex(value, length) {
    return ((Math.trunc(value) % length) + length) % length;
}
function normalizeFace(spec) {
    return {
        shape: clampIndex(spec.shape, SHAPES.length),
        ink: clampIndex(spec.ink, INKS.length),
        inkB: clampIndex(spec.inkB, INKS.length),
        eyes: clampIndex(spec.eyes, EYES.length),
        mouth: clampIndex(spec.mouth, MOUTHS.length),
        acc: clampIndex(spec.acc, ACCESSORIES.length),
    };
}
/** Nearest ink for an old `hue:NNN` value so existing bots keep their color family. */
function inkForHue(deg) {
    let best = 0;
    let bestD = 999;
    INKS.forEach((ink, i) => {
        const d = Math.min(Math.abs(hueOf(ink.hex) - deg), 360 - Math.abs(hueOf(ink.hex) - deg));
        if (d < bestD) {
            bestD = d;
            best = i;
        }
    });
    return best;
}
/** Resolve a bot's face from its stored `emoji` value, falling back to its handle. */
function resolveFace(handle, stored) {
    const raw = stored?.trim() ?? "";
    const m = FACE_RE.exec(raw);
    if (m) {
        return normalizeFace({
            shape: Number(m[1]),
            ink: Number(m[2]),
            inkB: Number(m[3]),
            eyes: Number(m[4]),
            mouth: Number(m[5]),
            acc: Number(m[6]),
        });
    }
    const base = faceFromSeed(handle);
    const hue = HUE_RE.exec(raw);
    if (hue) {
        const ink = inkForHue(Number.parseFloat(hue[1]));
        return { ...base, ink, inkB: partnerInk(ink, 0.37) };
    }
    return base;
}
function inkHex(spec) {
    return INKS[spec.ink].hex;
}
const SHAPE_PARAMS = [
    { m: 0, n1: 2, n2: 2, n3: 2, sx: 1, sy: 0.93, rot: 0 },
    { m: 4, n1: 4, n2: 4, n3: 4, sx: 0.96, sy: 0.92, rot: 0 },
    { m: 3, n1: 5, n2: 11, n3: 11, sx: 1.02, sy: 0.98, rot: -Math.PI / 2 },
    { m: 0, n1: 2, n2: 2, n3: 2, sx: 1, sy: 1, rot: 0, lobes: 7, lobeA: 0.075 },
    { m: 0, n1: 2, n2: 2, n3: 2, sx: 1, sy: 1, rot: 0, lobes: 11, lobeA: 0.05, square: true },
    { m: 4, n1: 3, n2: 3, n3: 3, sx: 0.74, sy: 1, rot: 0 },
    { m: 0, n1: 2, n2: 2, n3: 2, sx: 1, sy: 0.78, rot: 0 },
    { m: 0, n1: 2, n2: 2, n3: 2, sx: 0.9, sy: 1, rot: 0, wavyBottom: true },
];
/** Gielis superformula radius. */
function superformula(theta, p) {
    if (p.m === 0)
        return 1;
    const t = (p.m * theta) / 4;
    const a = Math.abs(Math.cos(t)) ** p.n2;
    const b = Math.abs(Math.sin(t)) ** p.n3;
    return (a + b) ** (-1 / p.n1);
}
const geometryCache = new Map();
function bodyGeometry(shape) {
    const cached = geometryCache.get(shape);
    if (cached)
        return cached;
    const p = SHAPE_PARAMS[clampIndex(shape, SHAPE_PARAMS.length)];
    const steps = 120;
    const raw = [];
    for (let i = 0; i < steps; i++) {
        const theta = (i / steps) * Math.PI * 2;
        let r = superformula(theta + p.rot, p);
        if (p.lobes && p.lobeA) {
            const wave = Math.cos(p.lobes * theta);
            const shaped = p.square ? Math.sign(wave) * Math.abs(wave) ** 0.35 : wave;
            r *= 1 + p.lobeA * shaped;
        }
        if (p.wavyBottom && Math.sin(theta) > 0.15) {
            r *= 1 + 0.055 * Math.cos(9 * theta) * Math.min(1, (Math.sin(theta) - 0.15) * 3);
        }
        raw.push([Math.cos(theta) * r, Math.sin(theta) * r]);
    }
    if (p.wavyBottom) {
        for (const pt of raw) {
            if (pt[1] > 0)
                pt[1] *= 1.18;
            if (pt[1] < 0)
                pt[0] *= 1 - 0.08 * -pt[1];
        }
    }
    const xs = raw.map((q) => q[0]);
    const ys = raw.map((q) => q[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const w = 74 * p.sx;
    const h = 74 * p.sy;
    const cx = 50;
    const cy = 58;
    const pts = raw.map(([x, y]) => [
        cx + ((x - minX) / (maxX - minX) - 0.5) * w,
        cy + ((y - minY) / (maxY - minY) - 0.5) * h,
    ]);
    const path = `M${pts.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join("L")}Z`;
    const geo = {
        path,
        top: cy - h / 2,
        bottom: cy + h / 2,
        left: cx - w / 2,
        right: cx + w / 2,
        cx,
        cy,
    };
    geometryCache.set(shape, geo);
    return geo;
}
function el(tag, attrs, ...children) {
    return [tag, attrs, ...children.filter(Boolean)];
}
function eyesNode(spec, geo, small) {
    const ey = geo.cy - 4;
    const spread = Math.min(13, (geo.right - geo.left) * 0.19);
    const lx = geo.cx - spread;
    const rx = geo.cx + spread;
    const k = small ? 1.3 : 1;
    const pupil = (x, y, r) => el("circle", { class: "face-pupil", cx: x, cy: y, r: r * k, fill: KEY });
    const style = spec.eyes;
    const parts = [];
    if (style === 0) {
        parts.push(pupil(lx, ey, 4.6), pupil(rx, ey, 4.6));
    }
    else if (style === 1) {
        for (const x of [lx, rx]) {
            parts.push(el("ellipse", { cx: x, cy: ey, rx: 7.4 * k, ry: 8.6 * k, fill: PAPER }));
            parts.push(pupil(x + 1, ey + 1.5, 3.9));
        }
    }
    else if (style === 2) {
        for (const x of [lx, rx]) {
            parts.push(el("ellipse", { class: "face-pupil", cx: x, cy: ey, rx: 3.3 * k, ry: 6 * k, fill: KEY }));
        }
    }
    else if (style === 3) {
        parts.push(el("circle", { cx: geo.cx, cy: ey - 1, r: 12 * Math.min(k, 1.15), fill: PAPER }));
        parts.push(pupil(geo.cx + 1, ey, 5.6));
    }
    else if (style === 4) {
        for (const x of [lx, rx]) {
            parts.push(el("circle", { cx: x, cy: ey, r: 6.6 * k, fill: PAPER }));
            parts.push(pupil(x, ey + 1.8, 3.5));
            parts.push(el("path", {
                d: `M${x - 7.4 * k} ${ey - 2.6}Q${x} ${ey - 11 * k} ${x + 7.4 * k} ${ey - 2.6}Z`,
                fill: "var(--face-ink)",
                class: "face-lid",
            }));
            parts.push(el("path", {
                d: `M${x - 6.6 * k} ${ey - 2.4}Q${x} ${ey - 3.6} ${x + 6.6 * k} ${ey - 2.4}`,
                stroke: KEY,
                "stroke-width": 1.8,
                "stroke-linecap": "round",
            }));
        }
    }
    else {
        for (const x of [lx, rx]) {
            parts.push(el("circle", { cx: x, cy: ey, r: 7.6 * k, fill: PAPER, stroke: KEY, "stroke-width": 2.4 }));
            parts.push(pupil(x, ey + 0.8, 3.2));
        }
        parts.push(el("path", {
            d: `M${lx + 7.6 * k} ${ey - 1}Q${geo.cx} ${ey - 4} ${rx - 7.6 * k} ${ey - 1}`,
            stroke: KEY,
            "stroke-width": 2.4,
            fill: "none",
            "stroke-linecap": "round",
        }));
    }
    const happy = el("g", { class: "face-eyes-happy", fill: "none", stroke: KEY, "stroke-width": 3.2 * k, "stroke-linecap": "round" }, ...(spec.eyes === 3
        ? [el("path", { d: `M${geo.cx - 8} ${ey + 2}Q${geo.cx} ${ey - 8} ${geo.cx + 8} ${ey + 2}` })]
        : [lx, rx].map((x) => el("path", { d: `M${x - 5} ${ey + 2}Q${x} ${ey - 5} ${x + 5} ${ey + 2}` }))));
    const failed = el("g", { class: "face-eyes-failed", stroke: KEY, "stroke-width": 3 * k, "stroke-linecap": "round" }, ...[lx, rx].map((x) => el("path", { d: `M${x - 4} ${ey - 4}L${x + 4} ${ey + 4}M${x + 4} ${ey - 4}L${x - 4} ${ey + 4}` })));
    const closed = el("g", { class: "face-eyes-closed", fill: "none", stroke: KEY, "stroke-width": 2.8 * k, "stroke-linecap": "round" }, ...[lx, rx].map((x) => el("path", { d: `M${x - 5} ${ey}Q${x} ${ey + 4} ${x + 5} ${ey}` })));
    return el("g", { class: "face-eyes" }, el("g", { class: "face-eyes-open" }, el("g", { class: "face-look" }, ...parts)), happy, failed, closed);
}
function mouthNode(spec, geo) {
    const my = geo.cy + 10;
    const x = geo.cx;
    const s = { stroke: KEY, "stroke-width": 2.6, fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round" };
    let shape = null;
    switch (spec.mouth) {
        case 0:
            shape = el("path", { ...s, d: `M${x - 6} ${my}Q${x} ${my + 6} ${x + 6} ${my}` });
            break;
        case 1:
            shape = el("ellipse", { cx: x, cy: my + 1.5, rx: 3, ry: 3.6, fill: KEY });
            break;
        case 2:
            shape = el("path", { ...s, d: `M${x - 5} ${my + 1.5}H${x + 5}` });
            break;
        case 3:
            shape = el("path", { ...s, d: `M${x - 7} ${my}Q${x - 3.5} ${my + 5} ${x} ${my}Q${x + 3.5} ${my + 5} ${x + 7} ${my}` });
            break;
        case 4:
            shape = el("path", { d: `M${x - 7} ${my - 1}H${x + 7}Q${x + 7} ${my + 8} ${x} ${my + 8}Q${x - 7} ${my + 8} ${x - 7} ${my - 1}Z`, fill: KEY });
            break;
        default:
            shape = null;
    }
    const talk = el("ellipse", { class: "face-mouth-talk", cx: x, cy: my + 2, rx: 4.2, ry: 4, fill: KEY });
    return el("g", { class: "face-mouth" }, shape ? el("g", { class: "face-mouth-rest" }, shape) : null, talk);
}
function accessoryNode(spec, geo) {
    const top = geo.top;
    const x = geo.cx;
    const b = "var(--face-ink-b)";
    const a = "var(--face-ink)";
    switch (spec.acc) {
        case 1:
            return el("g", { class: "face-acc face-acc-antenna" }, el("path", { d: `M${x} ${top + 3}V${top - 10}`, stroke: KEY, "stroke-width": 2.6, "stroke-linecap": "round" }), el("circle", { cx: x, cy: top - 13, r: 4.6, fill: b }));
        case 2:
            return el("g", { class: "face-acc face-acc-sprout" }, el("path", { d: `M${x} ${top + 3}Q${x - 1} ${top - 4} ${x + 1} ${top - 9}`, stroke: KEY, "stroke-width": 2.4, fill: "none", "stroke-linecap": "round" }), el("path", { d: `M${x + 1} ${top - 7}Q${x + 13} ${top - 17} ${x + 15} ${top - 6}Q${x + 7} ${top - 2} ${x + 1} ${top - 7}Z`, fill: b }), el("path", { d: `M${x} ${top - 5}Q${x - 10} ${top - 13} ${x - 12} ${top - 4}Q${x - 6} ${top - 1} ${x} ${top - 5}Z`, fill: b }));
        case 3:
            return el("g", { class: "face-acc", fill: b }, el("path", { d: `M${x - 16} ${top + 6}L${x - 20} ${top - 9}L${x - 7} ${top + 2}Z` }), el("path", { d: `M${x + 16} ${top + 6}L${x + 20} ${top - 9}L${x + 7} ${top + 2}Z` }));
        case 4:
            return el("g", { class: "face-acc", fill: a }, el("path", { d: `M${x - 24} ${top + 12}L${x - 22} ${top - 8}L${x - 8} ${top + 4}Z` }), el("path", { d: `M${x + 24} ${top + 12}L${x + 22} ${top - 8}L${x + 8} ${top + 4}Z` }), el("path", { d: `M${x - 20} ${top + 6}L${x - 19.5} ${top - 2}L${x - 13} ${top + 3}Z`, fill: b }), el("path", { d: `M${x + 20} ${top + 6}L${x + 19.5} ${top - 2}L${x + 13} ${top + 3}Z`, fill: b }));
        case 5:
            return el("ellipse", {
                class: "face-acc face-acc-halo",
                cx: x,
                cy: top - 7,
                rx: 15,
                ry: 4.2,
                fill: "none",
                stroke: b,
                "stroke-width": 3.4,
            });
        case 6:
            return el("g", { class: "face-acc", fill: KEY }, el("path", { d: `M${x - 9} ${top + 4}Q${x - 8} ${top - 9} ${x - 2} ${top - 11}Q${x - 4} ${top - 3} ${x - 1} ${top + 3}Z` }), el("path", { d: `M${x - 2} ${top + 3}Q${x + 2} ${top - 12} ${x + 9} ${top - 12}Q${x + 5} ${top - 4} ${x + 7} ${top + 4}Z` }));
        default:
            return null;
    }
}
/**
 * Build the SVG tree for a face. Detail scales with size:
 * under 20px is body and eyes, 20px adds the mouth, 32px adds the accessory.
 */
function renderFace(spec, opts) {
    const geo = bodyGeometry(spec.shape);
    const tiny = opts.size < 18;
    const compact = opts.size < 20;
    const small = opts.size < 32;
    const hi = opts.size >= 48;
    const offset = small ? 3.2 : 3.6;
    const tone = `face-tone-${opts.uid}`;
    const toneMask = `face-tonemask-${opts.uid}`;
    const toneGrad = `face-tonegrad-${opts.uid}`;
    const clip = `face-clip-${opts.uid}`;
    const defs = hi
        ? el("defs", {}, el("clipPath", { id: clip }, el("path", { d: geo.path })), el("pattern", { id: tone, width: 3.4, height: 3.4, patternUnits: "userSpaceOnUse", patternTransform: "rotate(22)" }, el("circle", { cx: 1.7, cy: 1.7, r: 0.95, fill: KEY })), el("linearGradient", { id: toneGrad, x1: 0.15, y1: 0.1, x2: 0.9, y2: 1 }, el("stop", { offset: 0.45, "stop-color": "#fff", "stop-opacity": 0 }), el("stop", { offset: 1, "stop-color": "#fff", "stop-opacity": 1 })), el("mask", { id: toneMask }, el("rect", { x: 0, y: 0, width: 100, height: 100, fill: `url(#${toneGrad})` })))
        : null;
    const body = el("g", { class: "face-body" }, el("path", { class: "face-plate", d: geo.path, fill: "var(--face-ink-b)", transform: `translate(${offset} ${offset * 0.8})` }), el("path", { class: "face-fill", d: geo.path, fill: "var(--face-ink)" }), hi
        ? el("g", { "clip-path": `url(#${clip})` }, el("rect", { x: 0, y: 0, width: 100, height: 100, fill: `url(#${tone})`, mask: `url(#${toneMask})`, opacity: 0.28 }), el("path", {
            d: `M${geo.left + 8} ${geo.top + 16}Q${geo.left + 12} ${geo.top + 6} ${geo.cx - 6} ${geo.top + 5}`,
            stroke: "#fff",
            "stroke-opacity": 0.55,
            "stroke-width": 3,
            fill: "none",
            "stroke-linecap": "round",
        }))
        : null, compact ? null : mouthNode(spec, geo), eyesNode(spec, geo, small), !small && (spec.mouth === 0 || spec.mouth === 3)
        ? el("g", { class: "face-cheeks", fill: "var(--face-ink-b)", opacity: 0.75 }, el("ellipse", { cx: geo.cx - 19, cy: geo.cy + 7, rx: 4.2, ry: 2.6 }), el("ellipse", { cx: geo.cx + 19, cy: geo.cy + 7, rx: 4.2, ry: 2.6 }))
        : null);
    const thinking = small
        ? null
        : el("g", { class: "face-thought", fill: KEY }, el("circle", { cx: geo.right - 2, cy: geo.top + 2, r: 2.2 }), el("circle", { cx: geo.right + 5, cy: geo.top - 5, r: 3 }), el("circle", { cx: geo.right + 13, cy: geo.top - 13, r: 4 }));
    return el("svg", {
        class: `face${tiny ? " face-tiny" : ""}${small ? " face-small" : ""}`,
        viewBox: compact ? "9 17 86 86" : small ? "-1 1 102 102" : "-6 -12 112 112",
        "aria-hidden": "true",
        focusable: "false",
    }, defs, el("g", { class: "face-rig" }, small ? null : accessoryNode(spec, geo), body, thinking));
}
/** Serialize a face tree to an SVG string (used by the static site and exports). */
function faceToSvgString(node) {
    const [tag, attrs, ...children] = node;
    const attrText = Object.entries(attrs)
        .map(([k, v]) => ` ${k}="${String(v).replace(/"/g, "&quot;")}"`)
        .join("");
    return `<${tag}${attrText}>${children.map(faceToSvgString).join("")}</${tag}>`;
}
/** Build a DOM node from a face tree (no framework). */
function faceToDom(node, doc = document) {
    const [tag, attrs, ...children] = node;
    const elem = doc.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs))
        elem.setAttribute(k, String(v));
    for (const child of children)
        elem.appendChild(faceToDom(child, doc));
    return elem;
}
/** Inline CSS variables for a spec. */
function faceVars(spec) {
    return {
        "--face-ink": INKS[spec.ink].hex,
        "--face-ink-b": INKS[spec.inkB].hex,
    };
}
/** Stable small per-face delay so a row of faces never blinks in unison. */
function blinkDelay(spec) {
    const n = (spec.shape * 7 + spec.ink * 13 + spec.eyes * 5 + spec.acc * 3) % 23;
    return `${(n / 23) * 5}s`;
}

/**
 * Shared pointer tracking: faces marked with `data-look` turn their pupils
 * toward the cursor. One listener and one rAF for the whole page.
 */
const tracked = new Set();
let pointerX = -1;
let pointerY = -1;
let frame = 0;
let listening = false;
function update() {
    frame = 0;
    if (pointerX < 0)
        return;
    for (const host of tracked) {
        const rect = host.getBoundingClientRect();
        if (rect.width === 0 || rect.bottom < 0 || rect.top > window.innerHeight)
            continue;
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height * 0.5;
        const dx = pointerX - cx;
        const dy = pointerY - cy;
        const dist = Math.hypot(dx, dy) || 1;
        const reach = Math.min(1, dist / 240);
        host.style.setProperty("--lx", ((dx / dist) * 3.2 * reach).toFixed(2));
        host.style.setProperty("--ly", ((dy / dist) * 2.6 * reach).toFixed(2));
    }
}
function onMove(event) {
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (!frame)
        frame = requestAnimationFrame(update);
}
function trackLook(host) {
    if (typeof window === "undefined")
        return () => { };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
        return () => { };
    tracked.add(host);
    if (!listening) {
        window.addEventListener("pointermove", onMove, { passive: true });
        listening = true;
    }
    return () => {
        tracked.delete(host);
        if (tracked.size === 0 && listening) {
            window.removeEventListener("pointermove", onMove);
            listening = false;
        }
    };
}

let counter = 0;
/** Replace the contents of `host` with a live face. */
function mount(host, spec, opts = {}) {
    const size = opts.size ?? (host.getBoundingClientRect().width || 64);
    host.classList.add("face-host");
    host.style.width = `${size}px`;
    host.style.height = `${size}px`;
    host.style.setProperty("--blink-delay", blinkDelay(spec));
    for (const [k, v] of Object.entries(faceVars(spec)))
        host.style.setProperty(k, v);
    host.dataset.state = opts.state ?? host.dataset.state ?? "idle";
    host.replaceChildren(faceToDom(renderFace(spec, { size, uid: `s${counter++}` })));
    if ((opts.look ?? size >= 32) && !host.dataset.lookBound) {
        host.dataset.lookBound = "1";
        trackLook(host);
    }
}
window.CrewFaces = {
    INKS,
    SHAPES,
    EYES,
    MOUTHS,
    ACCESSORIES,
    faceFromSeed,
    randomFace,
    resolveFace,
    encodeFace,
    bodyGeometry,
    renderFace,
    mount,
};
})();
