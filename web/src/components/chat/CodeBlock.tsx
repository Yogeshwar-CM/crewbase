import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Copy } from "lucide-react";
import { cn, DURATIONS, EASE_OUT, useReducedMotion } from "../ui";

export interface CodeBlockProps {
  lang?: string;
  code: string;
  className?: string;
}

export function CodeBlock({ lang, code, className }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const reduced = useReducedMotion();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  return (
    <div
      className={cn(
        "my-2.5 rounded-[8px] overflow-hidden border border-subtle bg-code-bg",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 h-8 px-3 border-b border-subtle bg-surface/50 select-none">
        <span className="font-mono text-[11px] font-medium text-muted lowercase truncate">
          {lang?.trim() || "text"}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={copied ? "Code copied" : "Copy code"}
          className={cn(
            "inline-flex items-center gap-1.5 h-6 px-2 rounded-[5px] text-[11px] font-medium cursor-pointer",
            "transition-colors duration-[90ms]",
            copied
              ? "text-success-text bg-success-soft"
              : "text-muted hover:text-primary hover:bg-hover",
          )}
        >
          <AnimatePresence mode="wait" initial={false}>
            {copied ? (
              <motion.span
                key="copied"
                initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.85 }}
                transition={{
                  duration: reduced ? DURATIONS.reducedFade : 0.12,
                  ease: EASE_OUT,
                }}
                className="inline-flex items-center gap-1"
              >
                <Check size={12} strokeWidth={2} />
                <span>Copied</span>
              </motion.span>
            ) : (
              <motion.span
                key="copy"
                initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.85 }}
                transition={{
                  duration: reduced ? DURATIONS.reducedFade : 0.12,
                  ease: EASE_OUT,
                }}
                className="inline-flex items-center gap-1"
              >
                <Copy size={12} strokeWidth={1.75} />
                <span>Copy</span>
              </motion.span>
            )}
          </AnimatePresence>
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[12.5px] leading-[1.6] font-mono text-primary m-0 whitespace-pre">
        <code className="font-mono">{code}</code>
      </pre>
    </div>
  );
}
