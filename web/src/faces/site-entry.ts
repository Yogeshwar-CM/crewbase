import {
  ACCESSORIES,
  EYES,
  INKS,
  MOUTHS,
  SHAPES,
  blinkDelay,
  bodyGeometry,
  encodeFace,
  faceFromSeed,
  faceToDom,
  faceVars,
  randomFace,
  renderFace,
  resolveFace,
  type FaceSpec,
  type FaceState,
} from "./core";
import { trackLook } from "./look";

let counter = 0;

/** Replace the contents of `host` with a live face. */
function mount(host: HTMLElement, spec: FaceSpec, opts: { size?: number; state?: FaceState; look?: boolean } = {}): void {
  const size = opts.size ?? (host.getBoundingClientRect().width || 64);
  host.classList.add("face-host");
  host.style.width = `${size}px`;
  host.style.height = `${size}px`;
  host.style.setProperty("--blink-delay", blinkDelay(spec));
  for (const [k, v] of Object.entries(faceVars(spec))) host.style.setProperty(k, v);
  host.dataset.state = opts.state ?? host.dataset.state ?? "idle";
  host.replaceChildren(faceToDom(renderFace(spec, { size, uid: `s${counter++}` })));
  if ((opts.look ?? size >= 32) && !host.dataset.lookBound) {
    host.dataset.lookBound = "1";
    trackLook(host);
  }
}

(window as unknown as { CrewFaces: unknown }).CrewFaces = {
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
