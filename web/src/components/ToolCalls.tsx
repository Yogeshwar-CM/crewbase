import { useState } from "react";
import type { CrewEvent } from "../types";
import { extractToolCalls, type ToolCallItem } from "../utils";
import { ChevronRightIcon, WrenchIcon } from "./Icons";

function ToolRow({ item, showOutput }: { item: ToolCallItem; showOutput: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const hasDetails = Boolean(item.output) || (item.input != null && item.input !== "");

  return (
    <div className="text-xs">
      <div className="flex items-center gap-2 py-0.5">
        <span
          className={`w-3.5 text-center font-mono text-[11px] shrink-0 ${
            item.status === "ok"
              ? "text-success"
              : item.status === "error"
                ? "text-danger"
                : "text-accent-text animate-pulse"
          }`}
          aria-label={item.status}
        >
          {item.status === "ok" ? "✓" : item.status === "error" ? "✗" : "·"}
        </span>
        <button
          type="button"
          disabled={!showOutput || !hasDetails}
          onClick={() => setExpanded((v) => !v)}
          className={`flex items-center gap-1.5 min-w-0 text-left ${
            showOutput && hasDetails ? "hover:text-fg cursor-pointer" : "cursor-default"
          }`}
        >
          <span className="font-mono font-medium text-fg-secondary shrink-0">{item.name}</span>
          {item.inputSummary && (
            <span className="font-mono text-fg-muted truncate">{item.inputSummary}</span>
          )}
        </button>
      </div>
      {showOutput && expanded && hasDetails && (
        <div className="ml-5 mt-1 mb-1.5 p-2 rounded bg-code-bg border border-border-subtle font-mono text-[11px] text-fg-secondary space-y-1.5 overflow-x-auto">
          {item.input != null && (
            <div>
              <div className="text-[10px] uppercase tracking-wider text-fg-muted mb-0.5">Input</div>
              <pre className="m-0 whitespace-pre-wrap break-all">
                {typeof item.input === "string" ? item.input : JSON.stringify(item.input, null, 2)}
              </pre>
            </div>
          )}
          {item.output && (
            <div>
              <div
                className={`text-[10px] uppercase tracking-wider mb-0.5 ${
                  item.status === "error" ? "text-danger-text" : "text-fg-muted"
                }`}
              >
                Output
              </div>
              <pre className="m-0 whitespace-pre-wrap break-all max-h-48 overflow-y-auto">
                {item.output}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function LiveToolCalls({ events }: { events: CrewEvent[] | undefined }) {
  const calls = extractToolCalls(events, false);
  if (calls.length === 0) return null;

  return (
    <div className="mt-2 rounded-lg bg-elevated/70 border border-border-subtle px-2.5 py-1.5 space-y-0.5">
      {calls.map((item) => (
        <ToolRow key={item.id} item={item} showOutput={false} />
      ))}
    </div>
  );
}

export function CollapsedToolCalls({
  events,
  fetched,
  onEnsureLoaded,
}: {
  events: CrewEvent[] | undefined;
  fetched: boolean;
  onEnsureLoaded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const calls = extractToolCalls(events, true);

  if (fetched && calls.length === 0) return null;
  if (!fetched && calls.length === 0) return null;

  const label = `${calls.length} tool ${calls.length === 1 ? "call" : "calls"}`;
  const hasError = calls.some((c) => c.status === "error");

  const toggle = () => {
    if (!open && !fetched) onEnsureLoaded();
    setOpen((v) => !v);
  };

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-fg-muted hover:text-fg hover:bg-hover border border-border-subtle transition-colors"
      >
        <ChevronRightIcon
          className={`w-3 h-3 transition-transform ${open ? "rotate-90" : ""}`}
        />
        <WrenchIcon className="w-3 h-3" />
        <span>{label}</span>
        {hasError && <span className="text-danger-text">· error</span>}
      </button>

      {open && (
        <div className="mt-1.5 rounded-lg bg-elevated/70 border border-border-subtle px-2.5 py-2 space-y-1">
          {calls.map((item) => (
            <ToolRow key={item.id} item={item} showOutput={true} />
          ))}
        </div>
      )}
    </div>
  );
}
