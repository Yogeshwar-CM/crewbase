import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Kbd } from "./Kbd";
import { cn, DURATIONS, EASE_OUT, useReducedMotion } from "./motion";

export type TooltipSide = "top" | "bottom" | "left" | "right";

export interface TooltipProps {
  content: ReactNode;
  shortcut?: string | string[];
  side?: TooltipSide;
  delay?: number;
  disabled?: boolean;
  className?: string;
  children: ReactElement<Record<string, unknown>>;
}

export function Tooltip({
  content,
  shortcut,
  side = "bottom",
  delay = 320,
  disabled = false,
  className,
  children,
}: TooltipProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; actualSide: TooltipSide } | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const reduced = useReducedMotion();

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const show = useCallback(() => {
    if (disabled || !content) return;
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      setOpen(true);
    }, delay);
  }, [disabled, content, delay, clearTimer]);

  const hide = useCallback(() => {
    clearTimer();
    setOpen(false);
  }, [clearTimer]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const tipRect = tipRef.current?.getBoundingClientRect();
    const tw = tipRect?.width ?? 120;
    const th = tipRect?.height ?? 26;
    const gap = 6;
    const pad = 8;

    let actualSide = side;
    if (side === "top" && rect.top - th - gap < pad) actualSide = "bottom";
    else if (side === "bottom" && rect.bottom + th + gap > window.innerHeight - pad) actualSide = "top";
    else if (side === "left" && rect.left - tw - gap < pad) actualSide = "right";
    else if (side === "right" && rect.right + tw + gap > window.innerWidth - pad) actualSide = "left";

    let top = 0;
    let left = 0;
    if (actualSide === "top") {
      top = rect.top - th - gap;
      left = rect.left + rect.width / 2 - tw / 2;
    } else if (actualSide === "bottom") {
      top = rect.bottom + gap;
      left = rect.left + rect.width / 2 - tw / 2;
    } else if (actualSide === "left") {
      top = rect.top + rect.height / 2 - th / 2;
      left = rect.left - tw - gap;
    } else {
      top = rect.top + rect.height / 2 - th / 2;
      left = rect.right + gap;
    }

    left = Math.max(pad, Math.min(window.innerWidth - tw - pad, left));
    top = Math.max(pad, Math.min(window.innerHeight - th - pad, top));
    setPos({ top, left, actualSide });
  }, [open, side, content, shortcut]);

  if (!isValidElement(children)) return children;

  const childProps = children.props as Record<string, unknown> & {
    onMouseEnter?: (e: React.MouseEvent) => void;
    onMouseLeave?: (e: React.MouseEvent) => void;
    onFocus?: (e: React.FocusEvent) => void;
    onBlur?: (e: React.FocusEvent) => void;
    onPointerDown?: (e: React.PointerEvent) => void;
  };

  const childRef = (children as unknown as { ref?: React.Ref<HTMLElement> }).ref;

  const setRefs = (el: HTMLElement | null) => {
    triggerRef.current = el;
    if (typeof childRef === "function") childRef(el);
    else if (childRef && typeof childRef === "object") {
      (childRef as React.MutableRefObject<HTMLElement | null>).current = el;
    }
  };

  const cloned = cloneElement(children, {
    ref: setRefs,
    onMouseEnter: (e: React.MouseEvent) => {
      childProps.onMouseEnter?.(e);
      show();
    },
    onMouseLeave: (e: React.MouseEvent) => {
      childProps.onMouseLeave?.(e);
      hide();
    },
    onFocus: (e: React.FocusEvent) => {
      childProps.onFocus?.(e);
      show();
    },
    onBlur: (e: React.FocusEvent) => {
      childProps.onBlur?.(e);
      hide();
    },
    onPointerDown: (e: React.PointerEvent) => {
      childProps.onPointerDown?.(e);
      hide();
    },
  });

  const originMap: Record<TooltipSide, string> = {
    top: "bottom center",
    bottom: "top center",
    left: "right center",
    right: "left center",
  };

  return (
    <>
      {cloned}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && !disabled && content && (
              <motion.div
                ref={tipRef}
                role="tooltip"
                initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
                transition={{
                  duration: reduced ? DURATIONS.reducedFade : DURATIONS.menu,
                  ease: EASE_OUT,
                }}
                style={{
                  position: "fixed",
                  top: pos?.top ?? -9999,
                  left: pos?.left ?? -9999,
                  transformOrigin: originMap[pos?.actualSide ?? side],
                  boxShadow: "var(--shadow-menu)",
                  visibility: pos ? "visible" : "hidden",
                }}
                className={cn(
                  "pointer-events-none z-[90] inline-flex items-center gap-2 px-2 py-1 rounded-[6px]",
                  "bg-surface border border-default text-[11.5px] font-medium text-primary whitespace-nowrap",
                  className,
                )}
              >
                <span>{content}</span>
                {shortcut && <Kbd keys={shortcut} size="xs" />}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
