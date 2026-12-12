/**
 * Shared pointer tracking: faces marked with `data-look` turn their pupils
 * toward the cursor. One listener and one rAF for the whole page.
 */

const tracked = new Set<HTMLElement>();
let pointerX = -1;
let pointerY = -1;
let frame = 0;
let listening = false;

function update(): void {
  frame = 0;
  if (pointerX < 0) return;
  for (const host of tracked) {
    const rect = host.getBoundingClientRect();
    if (rect.width === 0 || rect.bottom < 0 || rect.top > window.innerHeight) continue;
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

function onMove(event: PointerEvent): void {
  pointerX = event.clientX;
  pointerY = event.clientY;
  if (!frame) frame = requestAnimationFrame(update);
}

export function trackLook(host: HTMLElement): () => void {
  if (typeof window === "undefined") return () => {};
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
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
