import { useId, type KeyboardEvent, type ReactNode } from "react";
import { motion } from "motion/react";
import { cn, SPRING_LAYOUT, useReducedMotion } from "./motion";

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId?: string;
  size?: "sm" | "md";
  fullWidth?: boolean;
  "aria-label"?: string;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  size = "sm",
  fullWidth = false,
  "aria-label": ariaLabel,
  className,
}: SegmentedControlProps<T>) {
  const autoId = useId();
  const pillId = layoutId ?? `segmented-${autoId}`;
  const reduced = useReducedMotion();

  const enabledOptions = options.filter((o) => !o.disabled);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, optValue: T) => {
    const idx = enabledOptions.findIndex((o) => o.value === optValue);
    if (idx < 0) return;

    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      const next = enabledOptions[(idx + 1) % enabledOptions.length];
      if (next) onChange(next.value);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      const prev = enabledOptions[(idx - 1 + enabledOptions.length) % enabledOptions.length];
      if (prev) onChange(prev.value);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex items-center p-0.5 rounded-[7px] bg-elevated border border-subtle select-none",
        fullWidth && "w-full",
        className,
      )}
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={opt.disabled}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleKeyDown(e, opt.value)}
            className={cn(
              "relative inline-flex items-center justify-center gap-1.5 rounded-[5px] font-medium cursor-pointer",
              "transition-colors duration-[90ms] disabled:opacity-40 disabled:pointer-events-none",
              fullWidth && "flex-1",
              size === "sm" ? "h-6 px-2.5 text-[12px]" : "h-7 px-3 text-[12.5px]",
              selected ? "text-primary" : "text-muted hover:text-secondary",
            )}
          >
            {selected && (
              <motion.span
                layoutId={pillId}
                transition={reduced ? { duration: 0.08 } : SPRING_LAYOUT}
                className="absolute inset-0 rounded-[5px] bg-surface border border-default"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {opt.icon}
              <span>{opt.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
