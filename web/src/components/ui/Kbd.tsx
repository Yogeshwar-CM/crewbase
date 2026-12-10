import type { ReactNode } from "react";
import { cn, isMacPlatform } from "./motion";

export interface KbdProps {
  /** Key tokens like ["mod", "K"] or "mod+shift+\\" or children */
  keys?: string | string[];
  children?: ReactNode;
  size?: "xs" | "sm";
  className?: string;
}

function formatKeyToken(token: string, mac: boolean): string {
  const lower = token.trim().toLowerCase();
  switch (lower) {
    case "mod":
    case "cmd":
    case "meta":
    case "⌘":
      return mac ? "⌘" : "Ctrl";
    case "ctrl":
    case "control":
      return mac ? "⌃" : "Ctrl";
    case "shift":
    case "⇧":
      return mac ? "⇧" : "Shift";
    case "alt":
    case "opt":
    case "option":
    case "⌥":
      return mac ? "⌥" : "Alt";
    case "enter":
    case "return":
      return "↵";
    case "esc":
    case "escape":
      return "Esc";
    case "backspace":
      return "⌫";
    case "up":
      return "↑";
    case "down":
      return "↓";
    case "left":
      return "←";
    case "right":
      return "→";
    default:
      return token.length === 1 ? token.toUpperCase() : token;
  }
}

export function Kbd({ keys, children, size = "sm", className }: KbdProps) {
  const mac = isMacPlatform();

  const sizeClass =
    size === "xs"
      ? "h-[17px] min-w-[17px] px-1 text-[10px]"
      : "h-[19px] min-w-[19px] px-1.5 text-[10.5px]";

  const baseCap = cn(
    "inline-flex items-center justify-center rounded-[4px] font-mono font-medium leading-none tabular-nums",
    "bg-elevated/90 border border-default text-muted select-none shrink-0",
    sizeClass,
  );

  if (keys !== undefined) {
    const tokens = Array.isArray(keys) ? keys : keys.split("+").filter(Boolean);
    const formatted = tokens.map((t) => formatKeyToken(t, mac));

    // On macOS compact modifier combos render cleanly as a single keycap or joined caps
    if (mac && formatted.every((t) => t.length <= 2)) {
      return (
        <kbd className={cn(baseCap, "tracking-[0.04em]", className)}>
          {formatted.join("")}
        </kbd>
      );
    }

    return (
      <span className={cn("inline-flex items-center gap-0.5 shrink-0", className)}>
        {formatted.map((part, idx) => (
          <kbd key={`${part}-${idx}`} className={baseCap}>
            {part}
          </kbd>
        ))}
      </span>
    );
  }

  return <kbd className={cn(baseCap, className)}>{children}</kbd>;
}
