(() => {
  "use strict";

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ------------------------------------------------------------------------
     0. Bot avatars: swap every orb for the bot's face
     ------------------------------------------------------------------------ */
  const ORB_HUE_TO_BOT = { 182: "atlas", 54: "forge", 326: "lens" };
  const ORB_SIZE = { "orb-brand": 26, "orb-xs": 22, "orb-sm": 40, "orb-md": 56, "orb-hero": 84 };

  function initFaces() {
    const F = window.CrewFaces;
    if (!F) return;
    document.querySelectorAll(".orb").forEach((orb) => {
      const hue = Number.parseInt(orb.style.getPropertyValue("--orb-hue"), 10);
      const handle = ORB_HUE_TO_BOT[hue] || "atlas";
      const sizeClass = Object.keys(ORB_SIZE).find((c) => orb.classList.contains(c));
      const size = ORB_SIZE[sizeClass] || 32;
      const host = document.createElement("span");
      host.className = "bot-face";
      host.setAttribute("aria-hidden", "true");
      host.dataset.bot = handle;
      orb.replaceWith(host);
      F.mount(host, F.faceFromSeed(handle), { size, state: "idle", look: size >= 30 });
    });
  }

  /* ------------------------------------------------------------------------
     1. OS-aware Download button label
     ------------------------------------------------------------------------ */
  const RELEASES_URL = "https://github.com/Yogeshwar-CM/crewbase/releases/latest";

  function detectOs() {
    const ua = navigator.userAgent || "";
    if (/android|iphone|ipad|ipod|mobile/i.test(ua)) return "mobile";
    const platform = ((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || ua).toLowerCase();
    if (platform.includes("mac")) return "mac";
    if (platform.includes("win")) return "windows";
    if (platform.includes("linux")) return "linux";
    return "other";
  }

  function pickAsset(assets, os, arch) {
    const find = (re) => assets.find((a) => re.test(a.name));
    if (os === "mac") {
      return arch === "x86" ? find(/^(?!.*arm64).*\.dmg$/) || find(/\.dmg$/) : find(/arm64\.dmg$/) || find(/\.dmg$/);
    }
    if (os === "windows") return find(/\.exe$/);
    if (os === "linux") return arch === "arm" ? find(/arm64\.AppImage$/) : find(/^(?!.*arm64).*\.AppImage$/);
    return null;
  }

  async function detectArch() {
    try {
      if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
        const v = await navigator.userAgentData.getHighEntropyValues(["architecture"]);
        if (v.architecture === "x86") return "x86";
        if (v.architecture === "arm") return "arm";
      }
    } catch {
      // Fall through to the default
    }
    return null;
  }

  async function initDownloadLabel() {
    const label = document.querySelector("[data-download-label]");
    const ctas = document.querySelectorAll("[data-download-cta]");
    const os = detectOs();
    const names = { mac: "macOS", windows: "Windows", linux: "Linux" };

    if (label) {
      label.textContent = names[os] ? `Download for ${names[os]}` : "Get the desktop app";
    }
    if (!names[os]) return;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      const res = await fetch("https://api.github.com/repos/Yogeshwar-CM/crewbase/releases/latest", {
        headers: { Accept: "application/vnd.github+json" },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!res.ok) return;
      const release = await res.json();
      const arch = (await detectArch()) || (os === "linux" ? "x86" : "arm");
      const asset = pickAsset(release.assets || [], os, arch);
      if (!asset) return;
      ctas.forEach((cta) => {
        cta.href = asset.browser_download_url;
        cta.removeAttribute("target");
      });
      const version = document.querySelector("[data-release-version]");
      if (version && release.tag_name) {
        version.textContent = release.tag_name;
        version.hidden = false;
      }
    } catch {
      // Keep the releases page link
    }
  }

  /* ------------------------------------------------------------------------
     2. Mobile navigation drawer
     ------------------------------------------------------------------------ */
  function initMobileNav() {
    const toggle = document.querySelector("[data-nav-toggle]");
    const drawer = document.getElementById("mobile-nav");
    if (!toggle || !drawer) return;

    const setOpen = (open) => {
      toggle.setAttribute("aria-expanded", String(open));
      drawer.hidden = !open;
    };

    toggle.addEventListener("click", () => {
      setOpen(drawer.hidden);
    });

    drawer.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => setOpen(false));
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !drawer.hidden) {
        setOpen(false);
        toggle.focus();
      }
    });
  }

  /* ------------------------------------------------------------------------
     3. Copy-to-clipboard controls
     ------------------------------------------------------------------------ */
  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    document.body.removeChild(area);
  }

  function initCopyButtons() {
    document.querySelectorAll("[data-copy]").forEach((btn) => {
      let timer = null;
      btn.addEventListener("click", async () => {
        const text = btn.getAttribute("data-copy");
        if (!text) return;
        try {
          await copyText(text);
          btn.classList.add("is-copied");
          const label = btn.querySelector("[data-copy-label]");
          const status = btn.querySelector("[data-copy-status]");
          if (label) label.textContent = "Copied";
          if (status) status.textContent = "Copied to clipboard";

          clearTimeout(timer);
          timer = setTimeout(() => {
            btn.classList.remove("is-copied");
            if (label) label.textContent = "Copy";
            if (status) status.textContent = "";
          }, 1800);
        } catch {
          // Ignore clipboard errors silently
        }
      });
    });
  }

  /* ------------------------------------------------------------------------
     4. Live GitHub star count (fails silently)
     ------------------------------------------------------------------------ */
  function formatStars(count) {
    if (count >= 1000) {
      return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}k`;
    }
    return String(count);
  }

  async function initGitHubStars() {
    const targets = document.querySelectorAll("[data-github-stars]");
    if (!targets.length) return;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      const res = await fetch("https://api.github.com/repos/Yogeshwar-CM/crewbase", {
        headers: { Accept: "application/vnd.github+json" },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!res.ok) return;

      const data = await res.json();
      if (typeof data.stargazers_count !== "number" || data.stargazers_count < 1) return;

      const formatted = formatStars(data.stargazers_count);
      targets.forEach((el) => {
        el.textContent = formatted;
        el.hidden = false;
      });
    } catch {
      // Fail silently when offline, rate-limited, or blocked
    }
  }

  /* ------------------------------------------------------------------------
     5. Hero orbital hand-off cycle
     ------------------------------------------------------------------------ */
  function initHeroConstellation() {
    if (reducedMotion) return;

    const root = document.querySelector("[data-constellation]");
    if (!root) return;

    const beams = Array.from(root.querySelectorAll("[data-beam]"));
    const nodes = Array.from(root.querySelectorAll("[data-orb-node]"));
    const dot = document.querySelector("[data-handoff-dot]");
    const text = document.querySelector("[data-handoff-text]");

    const stages = [
      { beam: 0, node: 0, hue: 182, msg: "@atlas → @forge · handing off spec" },
      { beam: 1, node: 1, hue: 54, msg: "@forge → @lens · diff ready for review" },
      { beam: -1, node: 2, hue: 326, msg: "@lens → @atlas · tests passing, ready to merge" },
    ];

    let index = 0;

    const activate = (i) => {
      const stage = stages[i];
      beams.forEach((b, idx) => {
        b.classList.remove("is-active");
        if (idx === stage.beam) {
          // Force reflow so the SVG stroke animation restarts cleanly
          void b.getBoundingClientRect();
          b.classList.add("is-active");
        }
      });

      nodes.forEach((n, idx) => {
        n.classList.toggle("is-active", idx === stage.node);
        const face = n.querySelector(".bot-face");
        if (face) face.dataset.state = idx === stage.node ? "talking" : "idle";
      });

      if (dot) dot.style.setProperty("--handoff-hue", String(stage.hue));
      if (text) text.textContent = stage.msg;
    };

    activate(0);
    setInterval(() => {
      if (document.hidden) return;
      index = (index + 1) % stages.length;
      activate(index);
    }, 2800);
  }

  /* ------------------------------------------------------------------------
     6. Scroll reveal via IntersectionObserver (transform & opacity only)
     ------------------------------------------------------------------------ */
  function initScrollReveal() {
    const els = Array.from(document.querySelectorAll(".reveal"));
    if (!els.length || reducedMotion || !("IntersectionObserver" in window)) {
      els.forEach((el) => el.classList.add("is-visible"));
      return;
    }

    document.documentElement.classList.add("js-ready");

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -32px 0px" }
    );

    els.forEach((el) => observer.observe(el));
  }

  /* ------------------------------------------------------------------------
     7. Feature vignette: MEMORY.md typing animation
     ------------------------------------------------------------------------ */
  function initMemorySnippet() {
    if (reducedMotion) return;

    const container = document.querySelector("[data-memory-snippet]");
    if (!container) return;

    const lines = Array.from(container.querySelectorAll("[data-type-line]"));
    if (!lines.length) return;

    const fullTexts = lines.map((el) => el.getAttribute("data-type-line") || el.textContent || "");
    let running = false;

    const runCycle = () => {
      if (running) return;
      running = true;

      let lineIdx = 0;
      let charIdx = 0;
      lines.forEach((el) => {
        el.textContent = "";
      });

      const step = () => {
        if (document.hidden) {
          setTimeout(step, 500);
          return;
        }
        const target = fullTexts[lineIdx];
        charIdx += 1;
        lines[lineIdx].textContent = target.slice(0, charIdx);

        if (charIdx < target.length) {
          setTimeout(step, 26);
        } else {
          lineIdx += 1;
          charIdx = 0;
          if (lineIdx < lines.length) {
            setTimeout(step, 340);
          } else {
            setTimeout(() => {
              running = false;
              runCycle();
            }, 4200);
          }
        }
      };

      setTimeout(step, 280);
    };

    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            runCycle();
            io.disconnect();
          }
        },
        { threshold: 0.25 }
      );
      io.observe(container);
    } else {
      runCycle();
    }
  }

  /* ------------------------------------------------------------------------
     8. Feature vignette: Routines live next-run countdown (weekdays 9:00)
     ------------------------------------------------------------------------ */
  function nextWeekdayNine(now) {
    const target = new Date(now);
    target.setHours(9, 0, 0, 0);

    if (target <= now) {
      target.setDate(target.getDate() + 1);
    }

    // Skip Saturday (6) and Sunday (0)
    while (target.getDay() === 0 || target.getDay() === 6) {
      target.setDate(target.getDate() + 1);
    }
    return target;
  }

  function initRoutineCountdown() {
    const el = document.querySelector("[data-routine-countdown]");
    if (!el) return;

    const pad = (n) => String(n).padStart(2, "0");

    const render = () => {
      const now = new Date();
      const target = nextWeekdayNine(now);
      const diffSec = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
      const days = Math.floor(diffSec / 86400);
      const hours = Math.floor((diffSec % 86400) / 3600);
      const mins = Math.floor((diffSec % 3600) / 60);
      const secs = diffSec % 60;

      el.textContent =
        days > 0
          ? `${days}d ${pad(hours)}:${pad(mins)}:${pad(secs)}`
          : `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
    };

    render();
    if (!reducedMotion) {
      setInterval(() => {
        if (!document.hidden) render();
      }, 1000);
    }
  }

  /* ------------------------------------------------------------------------
     9. Feature vignette: Workbench split-pane wireframe animation
     ------------------------------------------------------------------------ */
  function initWorkbenchDemo() {
    if (reducedMotion) return;

    const el = document.querySelector("[data-workbench-demo]");
    if (!el) return;

    const tabs = Array.from(el.querySelectorAll("[data-wb-tab]"));
    const layouts = ["single", "dual", "workbench"];
    let idx = 2;
    let visible = true;

    const apply = (layout) => {
      el.setAttribute("data-layout", layout);
      tabs.forEach((tab) => {
        tab.classList.toggle("is-active", tab.getAttribute("data-wb-tab") === layout);
      });
    };

    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => {
          visible = entries.some((e) => e.isIntersecting);
        },
        { threshold: 0.1 }
      );
      io.observe(el);
    }

    setInterval(() => {
      if (document.hidden || !visible) return;
      idx = (idx + 1) % layouts.length;
      apply(layouts[idx]);
    }, 2800);
  }

  /* ------------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------------ */
  initFaces();
  initDownloadLabel();
  initMobileNav();
  initCopyButtons();
  initGitHubStars();
  initHeroConstellation();
  initScrollReveal();
  initMemorySnippet();
  initRoutineCountdown();
  initWorkbenchDemo();
})();
