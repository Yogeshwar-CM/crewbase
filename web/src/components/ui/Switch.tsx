import { useId } from "react";
import { motion } from "motion/react";
import { cn, SPRING_LAYOUT, useReducedMotion } from "./motion";

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  description?: string;
  size?: "sm" | "md";
  className?: string;
}

export function Switch({
  checked,
  onChange,
  disabled = false,
  label,
  description,
  size = "md",
  className,
}: SwitchProps) {
  const id = useId();
  const reduced = useReducedMotion();

  const trackCls = size === "sm" ? "w-7 h-4 p-[2px]" : "w-9 h-5 p-[2px]";
  const thumbCls = size === "sm" ? "w-3 h-3" : "w-4 h-4";

  const control = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex items-center rounded-full shrink-0 cursor-pointer border transition-colors duration-[90ms]",
        "disabled:opacity-45 disabled:pointer-events-none",
        checked
          ? "bg-accent border-transparent justify-end"
          : "bg-elevated border-default justify-start",
        trackCls,
      )}
    >
      <motion.span
        layout
        transition={reduced ? { duration: 0.08 } : SPRING_LAYOUT}
        className={cn(
          "block rounded-full",
          checked ? "bg-accent-fg" : "bg-secondary",
          thumbCls,
        )}
      />
    </button>
  );

  if (!label && !description) {
    return <span className={cn("inline-flex", className)}>{control}</span>;
  }

  return (
    <div className={cn("flex items-center justify-between gap-3", className)}>
      <label htmlFor={id} className="min-w-0 cursor-pointer select-none">
        {label && <div className="text-ui font-medium text-primary leading-tight">{label}</div>}
        {description && <div className="text-ui-sm text-muted mt-0.5">{description}</div>}
      </label>
      {control}
    </div>
  );
}
