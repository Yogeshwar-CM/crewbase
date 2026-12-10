import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import type { Toast } from "../types";
import { cn, DURATIONS, EASE_OUT, useReducedMotion } from "./ui";

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: string) => void;
}) {
  const reduced = useReducedMotion();

  return (
    <div
      className="fixed bottom-9 right-4 z-[90] flex flex-col gap-2 max-w-sm w-full pointer-events-none"
      aria-live="polite"
      aria-atomic="false"
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const toneClass =
            t.tone === "error"
              ? "bg-surface border-danger-border text-danger-text"
              : t.tone === "success"
                ? "bg-surface border-success-border text-primary"
                : "bg-surface border-default text-primary";

          return (
            <motion.div
              key={t.id}
              layout
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.97 }}
              transition={{ duration: reduced ? DURATIONS.reducedFade : DURATIONS.menu, ease: EASE_OUT }}
              role={t.tone === "error" ? "alert" : "status"}
              style={{ boxShadow: "var(--shadow-menu)" }}
              className={cn(
                "pointer-events-auto flex items-start justify-between gap-2.5 px-3 py-2.5 rounded-[8px] border text-[12px]",
                toneClass,
              )}
            >
              <div className="flex items-start gap-2 min-w-0">
                <span
                  className={cn(
                    "mt-1 w-1.5 h-1.5 rounded-full shrink-0",
                    t.tone === "error"
                      ? "bg-danger"
                      : t.tone === "success"
                        ? "bg-success"
                        : "bg-accent",
                  )}
                />
                <span className="leading-snug break-words">{t.message}</span>
              </div>
              <button
                type="button"
                onClick={() => onDismiss(t.id)}
                className="p-0.5 rounded text-muted hover:text-primary hover:bg-hover shrink-0 cursor-pointer"
                aria-label="Dismiss notification"
              >
                <X size={13} strokeWidth={1.75} />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
