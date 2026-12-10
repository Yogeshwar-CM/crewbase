import {
  forwardRef,
  useEffect,
  useRef,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "./motion";

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  size?: "sm" | "md";
  leftIcon?: ReactNode;
  rightElement?: ReactNode;
  error?: string;
  mono?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { size = "md", leftIcon, rightElement, error, mono = false, className, ...rest },
  ref,
) {
  const heightCls = size === "sm" ? "h-7 text-[12px]" : "h-8 text-[13px]";

  if (leftIcon || rightElement) {
    return (
      <div className="w-full">
        <div
          className={cn(
            "flex items-center gap-2 rounded-[6px] bg-app border transition-colors duration-[90ms]",
            "focus-within:outline-2 focus-within:outline-brand focus-within:outline-offset-1",
            error
              ? "border-danger-border focus-within:border-danger"
              : "border-default focus-within:border-brand",
            heightCls,
            "px-2.5",
            className,
          )}
        >
          {leftIcon && <span className="text-muted shrink-0 inline-flex">{leftIcon}</span>}
          <input
            ref={ref}
            className={cn(
              "w-full min-w-0 bg-transparent text-primary placeholder:text-muted outline-none focus-visible:outline-none",
              mono && "font-mono",
            )}
            {...rest}
          />
          {rightElement && <span className="shrink-0 inline-flex">{rightElement}</span>}
        </div>
        {error && <p className="mt-1 mb-0 text-[11px] text-danger-text">{error}</p>}
      </div>
    );
  }

  return (
    <div className="w-full">
      <input
        ref={ref}
        className={cn(
          "w-full rounded-[6px] bg-app border px-2.5 text-primary placeholder:text-muted",
          "transition-colors duration-[90ms] disabled:opacity-45",
          error ? "border-danger-border" : "border-default hover:border-strong",
          heightCls,
          mono && "font-mono",
          className,
        )}
        {...rest}
      />
      {error && <p className="mt-1 mb-0 text-[11px] text-danger-text">{error}</p>}
    </div>
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  autoGrow?: boolean;
  maxRows?: number;
  error?: string;
  mono?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { autoGrow = false, maxRows = 10, error, mono = false, className, value, onChange, ...rest },
  ref,
) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);

  const setRefs = (el: HTMLTextAreaElement | null) => {
    internalRef.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) ref.current = el;
  };

  useEffect(() => {
    if (!autoGrow || !internalRef.current) return;
    const el = internalRef.current;
    el.style.height = "auto";
    const lineHeight = Number.parseFloat(getComputedStyle(el).lineHeight) || 20;
    const maxHeight = lineHeight * maxRows + 16;
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
  }, [autoGrow, maxRows, value]);

  return (
    <div className="w-full">
      <textarea
        ref={setRefs}
        value={value}
        onChange={onChange}
        className={cn(
          "w-full rounded-[6px] bg-app border px-2.5 py-2 text-[13px] text-primary placeholder:text-muted",
          "transition-colors duration-[90ms] resize-none disabled:opacity-45",
          error ? "border-danger-border" : "border-default hover:border-strong",
          mono && "font-mono text-[12.5px]",
          className,
        )}
        {...rest}
      />
      {error && <p className="mt-1 mb-0 text-[11px] text-danger-text">{error}</p>}
    </div>
  );
});

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> {
  size?: "sm" | "md";
  options?: SelectOption[];
  error?: string;
  mono?: boolean;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { size = "md", options, error, mono = false, className, children, ...rest },
  ref,
) {
  return (
    <div className="w-full">
      <div className="relative">
        <select
          ref={ref}
          className={cn(
            "w-full appearance-none rounded-[6px] bg-app border pl-2.5 pr-7 text-primary cursor-pointer",
            "transition-colors duration-[90ms] disabled:opacity-45",
            error ? "border-danger-border" : "border-default hover:border-strong",
            size === "sm" ? "h-7 text-[12px]" : "h-8 text-[13px]",
            mono && "font-mono",
            className,
          )}
          {...rest}
        >
          {options
            ? options.map((opt) => (
                <option
                  key={opt.value}
                  value={opt.value}
                  disabled={opt.disabled}
                  className="bg-surface text-primary"
                >
                  {opt.label}
                </option>
              ))
            : children}
        </select>
        <ChevronDown
          size={14}
          strokeWidth={1.75}
          className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted"
          aria-hidden="true"
        />
      </div>
      {error && <p className="mt-1 mb-0 text-[11px] text-danger-text">{error}</p>}
    </div>
  );
});
