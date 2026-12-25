export type ThemeId = "riso" | "riso-night" | "graphite" | "paper" | "midnight" | "ember" | "fjord";
export type ThemePreference = ThemeId | "system";

export interface ThemeMeta {
  id: ThemeId;
  label: string;
  description: string;
  mode: "dark" | "light";
  /** Preview swatch colors [background, surface, brand accent] */
  swatch: [string, string, string];
}

export const THEMES: ThemeMeta[] = [
  {
    id: "riso",
    label: "Riso",
    description: "The print shop: paper, key ink, the crew's riso inks",
    mode: "light",
    swatch: ["#f7f6f2", "#ffe14a", "#ff48b0"],
  },
  {
    id: "riso-night",
    label: "Riso Night",
    description: "Night ink with yellow controls and pink plates",
    mode: "dark",
    swatch: ["#16112c", "#ffe14a", "#ff48b0"],
  },
  {
    id: "graphite",
    label: "Graphite",
    description: "Neutral zinc near-black, white controls, violet focus",
    mode: "dark",
    swatch: ["#0b0b0d", "#18181c", "#8b5cf6"],
  },
  {
    id: "paper",
    label: "Paper",
    description: "Warm off-white, ink text, soft graphite borders",
    mode: "light",
    swatch: ["#fbfaf8", "#f1efe9", "#6d28d9"],
  },
  {
    id: "midnight",
    label: "Midnight",
    description: "Deep blue-black, cool slate text, electric blue focus",
    mode: "dark",
    swatch: ["#0a0d14", "#151c29", "#3b82f6"],
  },
  {
    id: "ember",
    label: "Ember",
    description: "Warm charcoal, parchment text, amber focus",
    mode: "dark",
    swatch: ["#120f0d", "#221c18", "#f59e0b"],
  },
  {
    id: "fjord",
    label: "Fjord",
    description: "Muted arctic dark, frost text, teal focus",
    mode: "dark",
    swatch: ["#1b2028", "#272e39", "#2dd4bf"],
  },
];

export const THEME_PREFERENCES: { id: ThemePreference; label: string }[] = [
  { id: "system", label: "System" },
  ...THEMES.map((t) => ({ id: t.id, label: t.label })),
];

const THEME_STORAGE_KEY = "crewbase.theme";
const VALID_PREFS = new Set<string>(["system", "riso", "riso-night", "graphite", "paper", "midnight", "ember", "fjord"]);

export function loadThemePreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored && VALID_PREFS.has(stored)) {
      return stored as ThemePreference;
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return "system";
}

export function saveThemePreference(pref: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    // Ignore storage access errors
  }
}

export function getSystemTheme(): ThemeId {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "riso";
  }
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "riso" : "riso-night";
}

export function resolveTheme(pref: ThemePreference): ThemeId {
  return pref === "system" ? getSystemTheme() : pref;
}

let switchTimer: number | null = null;

/**
 * Applies `data-theme` to `<html>`. When `animate` is true, enables a 180ms
 * color/border cross-fade class temporarily so regular UI interactions stay crisp.
 */
export function applyThemeToDocument(theme: ThemeId, animate = false): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const current = root.getAttribute("data-theme");

  if (animate && current && current !== theme) {
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduced) {
      root.classList.add("theme-switching");
      if (switchTimer !== null) window.clearTimeout(switchTimer);
      switchTimer = window.setTimeout(() => {
        root.classList.remove("theme-switching");
        switchTimer = null;
      }, 210);
    }
  }

  root.setAttribute("data-theme", theme);
}

/**
 * Subscribe to OS prefers-color-scheme changes for System theme mode.
 */
export function subscribeSystemTheme(onChange: (theme: ThemeId) => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mq = window.matchMedia("(prefers-color-scheme: light)");
  const handler = () => onChange(mq.matches ? "riso" : "riso-night");
  if (typeof mq.addEventListener === "function") {
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }
  mq.addListener(handler);
  return () => mq.removeListener(handler);
}

export function initTheme(): { preference: ThemePreference; resolved: ThemeId } {
  const preference = loadThemePreference();
  const resolved = resolveTheme(preference);
  applyThemeToDocument(resolved, false);
  return { preference, resolved };
}
