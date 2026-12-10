import type { ReactNode } from "react";
import { cn } from "./motion";

export type BadgeVariant = "neutral" | "success" | "warning" | "danger" | "brand";

export interface BadgeProps {
  variant?: BadgeVariant;
  size?: "xs" | "sm";
  dot?: boolean;
  className?: string;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral: "bg-elevated text-secondary border-subtle",
  success: "bg-success-soft text-success-text border-success-border",
  warning: "bg-warning-soft text-warning-text border-warning-border",
  danger: "bg-danger-soft text-danger-text border-danger-border",
  brand: "bg-brand-soft text-brand-fg border-brand/30",
};

const DOT_CLASSES: Record<BadgeVariant, string> = {
  neutral: "bg-muted",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  brand: "bg-brand",
};

export function Badge({
  variant = "neutral",
  size = "sm",
  dot = false,
  className,
  children,
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-[5px] border font-medium leading-none shrink-0 tabular-nums",
        size === "xs" ? "px-1.5 py-[3px] text-[10.5px]" : "px-2 py-1 text-[11.5px]",
        VARIANT_CLASSES[variant],
        className,
      )}
    >
      {dot && <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", DOT_CLASSES[variant])} />}
      {children}
    </span>
  );
}
