import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronRight, Copy, Wrench, X } from "lucide-react";
import type { CrewEvent } from "../../types";
import { extractToolCalls, type ToolCallItem } from "../../utils";
import { cn, DURATIONS, EASE_OUT, Spinner, useReducedMotion } from "../ui";
import {
  buildWorkLogSummary,
  classifyTool,
  formatToolPayload,
  formatToolSummaryLine,
  getToolIcon,
} from "./toolMeta";

export interface WorkLogRowProps {
  item: ToolCallItem;
  animateEnter?: boolean;
  compact?: boolean;
}

export function WorkLogRow({
  item,
  animateEnter = false,
  compact = false,
}: WorkLogRowProps) {
  const [expanded, setExpanded] = useState(false);
  const [copiedField, setCopiedField] = useState<"input" | "output" | null>(null);
  const reduced = useReducedMotion();

  const category = classifyTool(item.name);
  const Icon = getToolIcon(category);
  const summary = formatToolSummaryLine(item.name, item.input, item.inputSummary);
  const formattedInput = formatToolPayload(item.input);
  const hasInput = Boolean(formattedInput && formattedInput !== "{}" && formattedInput !== "null");
  const hasOutput = Boolean(item.output && item.output.length > 0);
  const hasDetails = hasInput || hasOutput;

  const copyPayload = async (field: "input" | "output", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <motion.div
      initial={
        animateEnter
          ? reduced
            ? { opacity: 0 }
            : { opacity: 0, x: -6 }
          : false
      }
      animate={{ opacity: 1, x: 0 }}
      transition={{
        duration: reduced ? DURATIONS.reducedFade : DURATIONS.menu,
        ease: EASE_OUT,
      }}
      className="border-b last:border-b-0 border-subtle/80"
    >
      <button
        type="button"
        disabled={!hasDetails}
        aria-expanded={hasDetails ? expanded : undefined}
        onClick={() => hasDetails && setExpanded((v) => !v)}
        className={cn(
          "w-full flex items-center gap-2 text-left transition-colors duration-[90ms]",
          compact ? "px-2 py-1.5" : "px-2.5 py-1.5",
          hasDetails
            ? "hover:bg-hover/70 cursor-pointer"
            : "cursor-default",
        )}
      >
        <span className="text-muted shrink-0 inline-flex items-center justify-center w-3.5 h-3.5">
          <Icon size={13} strokeWidth={1.75} />
        </span>

        <span className="font-mono text-[12px] font-medium text-primary shrink-0">
          {item.name}
        </span>

        {summary && (
          <span className="font-mono text-[11.5px] text-muted truncate flex-1 min-w-0">
            {summary}
          </span>
        )}
        {!summary && <span className="flex-1" />}

        <span className="inline-flex items-center gap-1.5 shrink-0">
          {item.status === "running" ? (
            <Spinner
              size={12}
              label="Running"
              className="text-secondary"
            />
          ) : item.status === "error" ? (
            <X
              size={13}
              strokeWidth={2}
              className="text-danger-text"
              aria-label="Failed"
            />
          ) : (
            <Check
              size={13}
              strokeWidth={2}
              className="text-success"
              aria-label="Succeeded"
            />
          )}

          {hasDetails && (
            <ChevronRight
              size={12}
              strokeWidth={1.75}
              className={cn(
                "text-muted transition-transform duration-[140ms]",
                expanded && "rotate-90 text-secondary",
              )}
            />
          )}
        </span>
      </button>

      <AnimatePresence initial={false}>
        {expanded && hasDetails && (
          <motion.div
            key="details"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{
              duration: reduced ? DURATIONS.reducedFade : 0.16,
              ease: EASE_OUT,
            }}
            className="overflow-hidden"
          >
            <div className="px-2.5 pb-2.5 pt-1 space-y-2 bg-code-bg/70 border-t border-subtle/80">
              {hasInput && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-meta text-[10px] text-muted">Input</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void copyPayload("input", formattedInput);
                      }}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] text-[10.5px] text-muted hover:text-primary hover:bg-hover cursor-pointer transition-colors duration-[90ms]"
                      aria-label="Copy tool input"
                    >
                      {copiedField === "input" ? (
                        <Check size={10} strokeWidth={2} className="text-success" />
                      ) : (
                        <Copy size={10} strokeWidth={1.75} />
                      )}
                      <span>{copiedField === "input" ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                  <pre className="m-0 p-2 rounded-[6px] bg-code-bg border border-subtle font-mono text-[11.5px] leading-[1.5] text-secondary whitespace-pre-wrap break-all max-h-[240px] overflow-auto">
                    {formattedInput}
                  </pre>
                </div>
              )}

              {hasOutput && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span
                      className={cn(
                        "text-meta text-[10px]",
                        item.status === "error" ? "text-danger-text" : "text-muted",
                      )}
                    >
                      {item.status === "error" ? "Error output" : "Output"}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void copyPayload("output", item.output ?? "");
                      }}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] text-[10.5px] text-muted hover:text-primary hover:bg-hover cursor-pointer transition-colors duration-[90ms]"
                      aria-label="Copy tool output"
                    >
                      {copiedField === "output" ? (
                        <Check size={10} strokeWidth={2} className="text-success" />
                      ) : (
                        <Copy size={10} strokeWidth={1.75} />
                      )}
                      <span>{copiedField === "output" ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                  <pre
                    className={cn(
                      "m-0 p-2 rounded-[6px] border font-mono text-[11.5px] leading-[1.5] whitespace-pre-wrap break-all max-h-[240px] overflow-auto",
                      item.status === "error"
                        ? "bg-danger-soft/40 border-danger-border text-danger-text"
                        : "bg-code-bg border-subtle text-secondary",
                    )}
                  >
                    {item.output}
                  </pre>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

export interface WorkLogProps {
  events: CrewEvent[] | undefined;
  active: boolean;
  fetched?: boolean;
  fetching?: boolean;
  onEnsureLoaded?: () => void;
  className?: string;
}

export function WorkLog({
  events,
  active,
  fetched = false,
  fetching = false,
  onEnsureLoaded,
  className,
}: WorkLogProps) {
  const [open, setOpen] = useState(false);
  const reduced = useReducedMotion();

  const calls = useMemo(() => extractToolCalls(events, !active), [events, active]);

  // Live mode while the run is actively streaming tool calls
  if (active) {
    if (calls.length === 0) return null;

    return (
      <div
        data-worklog="live"
        className={cn(
          "mb-2.5 rounded-[8px] bg-surface border border-subtle overflow-hidden",
          className,
        )}
      >
        {calls.map((item) => (
          <WorkLogRow key={item.id} item={item} animateEnter />
        ))}
      </div>
    );
  }

  // Completed run: nothing to show if no tool calls exist
  if (calls.length === 0) return null;

  const summary = buildWorkLogSummary(calls);
  const hasError = calls.some((c) => c.status === "error");

  const handleToggle = () => {
    if (!open && !fetched) {
      onEnsureLoaded?.();
    }
    setOpen((prev) => !prev);
  };

  return (
    <div data-worklog="collapsed" className={cn("mb-2", className)}>
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
        className={cn(
          "group inline-flex items-center gap-1.5 max-w-full px-2 py-1 rounded-[6px]",
          "text-[12px] text-muted hover:text-primary hover:bg-hover/80 border border-transparent hover:border-subtle",
          "transition-colors duration-[90ms] cursor-pointer select-none",
          open && "bg-surface border-subtle text-secondary",
        )}
      >
        <ChevronRight
          size={13}
          strokeWidth={1.75}
          className={cn(
            "shrink-0 text-muted transition-transform duration-[140ms]",
            open && "rotate-90 text-secondary",
          )}
        />
        <Wrench size={12} strokeWidth={1.75} className="shrink-0 text-muted" />
        <span className="truncate">{summary}</span>
        {hasError && (
          <span className="text-[11px] font-medium text-danger-text shrink-0">
            · error
          </span>
        )}
        {fetching && <Spinner size={11} className="ml-0.5 text-muted" />}
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="worklog-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{
              duration: reduced ? DURATIONS.reducedFade : 0.18,
              ease: EASE_OUT,
            }}
            className="overflow-hidden"
          >
            <div className="mt-1.5 rounded-[8px] bg-surface border border-subtle overflow-hidden">
              {calls.map((item) => (
                <WorkLogRow key={item.id} item={item} />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
