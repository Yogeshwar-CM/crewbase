import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "./motion";
import { Spinner } from "./Spinner";
import { Tooltip, type TooltipSide } from "./Tooltip";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "btn-plate bg-accent hover:bg-accent-hover text-accent-fg border border-transparent font-medium",
  secondary:
    "bg-elevated hover:bg-hover text-primary border border-default font-medium",
  ghost:
    "bg-transparent hover:bg-hover text-secondary hover:text-primary border border-transparent",
  danger:
    "bg-danger-soft hover:bg-danger/20 text-danger-text border border-danger-border font-medium",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: "h-7 px-2.5 text-[12px] rounded-[6px] gap-1.5",
  md: "h-8 px-3 text-[13px] rounded-[6px] gap-2",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "secondary",
    size = "md",
    loading = false,
    leftIcon,
    rightIcon,
    disabled,
    type = "button",
    className,
    children,
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        "inline-flex items-center justify-center shrink-0 select-none whitespace-nowrap cursor-pointer",
        "transition-colors duration-[90ms] disabled:opacity-45 disabled:pointer-events-none",
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner size={size === "sm" ? 12 : 14} /> : leftIcon}
      {children}
      {!loading && rightIcon}
    </button>
  );
});

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  label: string;
  icon: ReactNode;
  variant?: ButtonVariant;
  size?: "xs" | "sm" | "md";
  active?: boolean;
  tooltip?: ReactNode;
  shortcut?: string | string[];
  tooltipSide?: TooltipSide;
}

const ICON_BTN_SIZES = {
  xs: "w-6 h-6 rounded-[5px]",
  sm: "w-7 h-7 rounded-[6px]",
  md: "w-8 h-8 rounded-[6px]",
} as const;

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    label,
    icon,
    variant = "ghost",
    size = "sm",
    active = false,
    tooltip,
    shortcut,
    tooltipSide = "bottom",
    type = "button",
    className,
    ...rest
  },
  ref,
) {
  const btn = (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      className={cn(
        "inline-flex items-center justify-center shrink-0 select-none cursor-pointer",
        "transition-colors duration-[90ms] disabled:opacity-40 disabled:pointer-events-none",
        active
          ? "bg-active text-primary border border-transparent"
          : BUTTON_VARIANTS[variant],
        ICON_BTN_SIZES[size],
        className,
      )}
      {...rest}
    >
      {icon}
    </button>
  );

  if (tooltip || shortcut) {
    return (
      <Tooltip content={tooltip ?? label} shortcut={shortcut} side={tooltipSide}>
        {btn}
      </Tooltip>
    );
  }

  return btn;
});
