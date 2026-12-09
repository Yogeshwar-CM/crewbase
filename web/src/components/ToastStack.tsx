import type { Toast } from "../types";
import { CloseIcon } from "./Icons";

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm w-full pointer-events-none"
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((t) => {
        const toneClass =
          t.tone === "error"
            ? "bg-surface border-danger-border text-danger-text"
            : t.tone === "success"
              ? "bg-surface border-success/40 text-fg"
              : "bg-surface border-border-default text-fg";

        return (
          <div
            key={t.id}
            role={t.tone === "error" ? "alert" : "status"}
            className={`pointer-events-auto flex items-start justify-between gap-2.5 px-3.5 py-2.5 rounded-lg border text-xs shadow-lg ${toneClass}`}
          >
            <div className="flex items-start gap-2 min-w-0">
              <span
                className={`mt-1 w-1.5 h-1.5 rounded-full shrink-0 ${
                  t.tone === "error"
                    ? "bg-danger"
                    : t.tone === "success"
                      ? "bg-success"
                      : "bg-accent"
                }`}
              />
              <span className="leading-snug break-words">{t.message}</span>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="p-0.5 rounded text-fg-muted hover:text-fg shrink-0"
              aria-label="Dismiss notification"
            >
              <CloseIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
