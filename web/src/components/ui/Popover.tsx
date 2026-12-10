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
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { cn, DURATIONS, EASE_OUT, useReducedMotion } from "./motion";

export type PopoverSide = "bottom" | "top" | "left" | "right";
export type PopoverAlign = "start" | "center" | "end";

export interface PopoverProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactElement<Record<string, unknown>>;
  anchorRef?: RefObject<HTMLElement | null>;
  anchorPoint?: { x: number; y: number } | null;
  side?: PopoverSide;
  align?: PopoverAlign;
  sideOffset?: number;
  className?: string;
  role?: string;
  "aria-label"?: string;
  children: ReactNode | ((helpers: { close: () => void }) => ReactNode);
}

export function Popover({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  trigger,
  anchorRef,
  anchorPoint,
  side = "bottom",
  align = "start",
  sideOffset = 6,
  className,
  role = "dialog",
  "aria-label": ariaLabel,
  children,
}: PopoverProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  const internalTriggerRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const reduced = useReducedMotion();
  const [pos, setPos] = useState<{ top: number; left: number; origin: string } | null>(null);

  const computePosition = useCallback(() => {
    const panel = panelRef.current;
    const pw = panel?.offsetWidth ?? 220;
    const ph = panel?.offsetHeight ?? 140;
    const pad = 8;

    let rect: DOMRect;
    if (anchorPoint) {
      rect = new DOMRect(anchorPoint.x, anchorPoint.y, 0, 0);
    } else {
      const target = anchorRef?.current ?? internalTriggerRef.current;
      if (!target) return;
      rect = target.getBoundingClientRect();
    }

    let actualSide = side;
    if (side === "bottom" && rect.bottom + sideOffset + ph > window.innerHeight - pad && rect.top - sideOffset - ph > pad) {
      actualSide = "top";
    } else if (side === "top" && rect.top - sideOffset - ph < pad && rect.bottom + sideOffset + ph < window.innerHeight - pad) {
      actualSide = "bottom";
    } else if (side === "right" && rect.right + sideOffset + pw > window.innerWidth - pad) {
      actualSide = "left";
    } else if (side === "left" && rect.left - sideOffset - pw < pad) {
      actualSide = "right";
    }

    let top = 0;
    let left = 0;

    if (actualSide === "bottom" || actualSide === "top") {
      top = actualSide === "bottom" ? rect.bottom + sideOffset : rect.top - ph - sideOffset;
      if (align === "start") left = rect.left;
      else if (align === "end") left = rect.right - pw;
      else left = rect.left + rect.width / 2 - pw / 2;
    } else {
      left = actualSide === "right" ? rect.right + sideOffset : rect.left - pw - sideOffset;
      if (align === "start") top = rect.top;
      else if (align === "end") top = rect.bottom - ph;
      else top = rect.top + rect.height / 2 - ph / 2;
    }

    left = Math.max(pad, Math.min(window.innerWidth - pw - pad, left));
    top = Math.max(pad, Math.min(window.innerHeight - ph - pad, top));

    const vOrigin = actualSide === "top" ? "bottom" : "top";
    const hOrigin = align === "end" ? "right" : align === "center" ? "center" : "left";
    setPos({ top, left, origin: `${vOrigin} ${hOrigin}` });
  }, [anchorPoint, anchorRef, side, align, sideOffset]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    computePosition();
    const raf = requestAnimationFrame(computePosition);
    const onScrollOrResize = () => computePosition();
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open, computePosition]);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      const trig = anchorRef?.current ?? internalTriggerRef.current;
      if (trig?.contains(target)) return;
      setOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        (anchorRef?.current ?? internalTriggerRef.current)?.focus?.();
      }
    };

    document.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, setOpen, anchorRef]);

  let renderedTrigger: ReactNode = null;
  if (trigger && isValidElement(trigger)) {
    const tProps = trigger.props as Record<string, unknown> & {
      onClick?: (e: React.MouseEvent) => void;
    };
    const childRef = (trigger as unknown as { ref?: React.Ref<HTMLElement> }).ref;
    renderedTrigger = cloneElement(trigger, {
      ref: (el: HTMLElement | null) => {
        internalTriggerRef.current = el;
        if (typeof childRef === "function") childRef(el);
        else if (childRef && typeof childRef === "object") {
          (childRef as React.MutableRefObject<HTMLElement | null>).current = el;
        }
      },
      "aria-expanded": open,
      onClick: (e: React.MouseEvent) => {
        tProps.onClick?.(e);
        setOpen(!open);
      },
    });
  }

  return (
    <>
      {renderedTrigger}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={panelRef}
                role={role}
                aria-label={ariaLabel}
                initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
                transition={{
                  duration: reduced ? DURATIONS.reducedFade : DURATIONS.menu,
                  ease: EASE_OUT,
                }}
                style={{
                  position: "fixed",
                  top: pos?.top ?? -9999,
                  left: pos?.left ?? -9999,
                  transformOrigin: pos?.origin ?? "top left",
                  boxShadow: "var(--shadow-menu)",
                  visibility: pos ? "visible" : "hidden",
                }}
                className={cn(
                  "z-[80] rounded-[8px] bg-surface border border-default text-primary overflow-hidden",
                  className,
                )}
              >
                {typeof children === "function" ? children({ close: () => setOpen(false) }) : children}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
