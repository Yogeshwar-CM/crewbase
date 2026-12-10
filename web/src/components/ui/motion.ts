import { useReducedMotion } from "motion/react";

export const EASE_OUT = [0.2, 0.8, 0.2, 1] as const;

export const SPRING_LAYOUT = {
  type: "spring" as const,
  stiffness: 520,
  damping: 38,
};

export const DURATIONS = {
  hover: 0.09,
  menu: 0.14,
  dialog: 0.17,
  panel: 0.2,
  reducedFade: 0.08,
} as const;

export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

export function isMacPlatform(): boolean {
  if (typeof window === "undefined") return false;
  if (window.crewbaseDesktop?.platform) {
    return window.crewbaseDesktop.platform === "darwin";
  }
  const nav = typeof navigator !== "undefined" ? navigator : null;
  if (!nav) return false;
  const platform = (nav as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? nav.platform ?? "";
  return /mac|iphone|ipad|ipod/i.test(platform) || /Mac OS X/i.test(nav.userAgent ?? "");
}

export { useReducedMotion };
