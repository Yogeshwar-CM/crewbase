import { useEffect, useMemo, useRef, useState } from "react";
import { PanelRightClose, Square, TerminalSquare } from "lucide-react";
import type { ApprovalRequest, Bot, CrewEvent, Run } from "../../types";
import { extractToolCalls, type ToolCallItem } from "../../utils";
import { Orb, botHue } from "../Orb";
import { BotStepLine } from "../BotStep";
import { classifyTool, formatToolSummaryLine } from "./toolMeta";

/**
 * The console beside a chat: each bot's latest run in this thread, as a terminal.
 * Commands with their output, files read, and edits as diffs, streaming in as they happen.
 */
export function RunConsole({
  members,
  runs,
  events,
  approvals,
  onClose,
  onStop,
}: {
  members: Bot[];
  runs: Record<string, Run>;
  events: Record<string, CrewEvent[]>;
  approvals: ApprovalRequest[];
  onClose: () => void;
  onStop: (runId: string) => void;
}) {
  // Latest run per bot in this thread.
  const latestByBot = useMemo(() => {
    const out = new Map<string, Run>();
    for (const run of Object.values(runs)) {
      const prev = out.get(run.botId);
      if (!prev || run.startedAt > prev.startedAt) out.set(run.botId, run);
    }
    return out;
  }, [runs]);

  const withRuns = members.filter((m) => latestByBot.has(m.id));
  const runningBot = withRuns.find((m) => {
    const r = latestByBot.get(m.id);
    return r && (r.status === "running" || r.status === "queued");
  });
  const [picked, setPicked] = useState<string | null>(null);
  const [follow, setFollow] = useState(true);
  // Follow whoever is working, unless you picked someone yourself.
  const selectedId = (picked && withRuns.some((m) => m.id === picked) ? picked : null) ?? (follow ? runningBot?.id : null) ?? withRuns[withRuns.length - 1]?.id ?? null;
  const selected = members.find((m) => m.id === selectedId) ?? null;
  const run = selected ? latestByBot.get(selected.id) ?? null : null;
  const items = useMemo(
    () => (run ? extractToolCalls(events[run.id], run.status !== "running" && run.status !== "queued") : []),
    [run, events],
  );
  const waiting = approvals.find((a) => a.botId === selected?.id && a.status === "pending");

  const bodyRef = useRef<HTMLDivElement | null>(null);
  const stick = useRef(true);
  useEffect(() => {
    const el = bodyRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [items, waiting, selectedId]);

  const active = run && (run.status === "running" || run.status === "queued");

  return (
    <aside className="console" aria-label="Activity">
      <div className="console-head">
        <TerminalSquare size={14} strokeWidth={1.75} className="text-muted" />
        <span className="text-[12.5px] font-medium text-primary">Activity</span>
        <span className="flex-1" />
        {active && run && (
          <button type="button" className="console-icon" onClick={() => onStop(run.id)} aria-label={`Stop ${run ? "this run" : ""}`} title="Stop this run">
            <Square size={12} strokeWidth={2} />
          </button>
        )}
        <button type="button" className="console-icon" onClick={onClose} aria-label="Hide activity" title="Hide activity">
          <PanelRightClose size={15} strokeWidth={1.75} />
        </button>
      </div>

      {withRuns.length > 0 && (
        <div className="console-tabs" role="tablist" aria-label="Bots in this chat">
          {withRuns.map((m) => {
            const r = latestByBot.get(m.id)!;
            const on = m.id === selectedId;
            const live = r.status === "running" || r.status === "queued";
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={on}
                className="console-tab"
                onClick={() => {
                  setPicked(m.id);
                  setFollow(false);
                }}
              >
                <Orb seed={m.handle} hue={botHue(m)} size={18} state={live ? "running" : r.status === "failed" ? "failed" : "idle"} />
                <span className="truncate">{m.name}</span>
              </button>
            );
          })}
          {!follow && (
            <button type="button" className="console-follow" onClick={() => { setPicked(null); setFollow(true); }}>
              Follow live
            </button>
          )}
        </div>
      )}

      <div
        ref={bodyRef}
        className="console-body"
        role="log"
        aria-live="off"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
        }}
      >
        {!selected || !run ? (
          <p className="console-empty">When a bot works here, its commands, output and edits stream in.</p>
        ) : (
          <>
            <div className="console-meta">
              <span className="text-primary font-medium">{selected.name}</span>
              <BotStepLine botId={selected.id} />
            </div>
            {items.length === 0 && <div className="console-line dim">{active ? "Starting…" : "No tools used in this run."}</div>}
            {items.map((item) => (
              <ConsoleItem key={item.id} item={item} />
            ))}
            {waiting && (
              <div className="console-line warn">
                Waiting for your approval: <span className="text-primary">{waiting.summary}</span>
              </div>
            )}
            {active && !waiting && <div className="console-caret" aria-hidden="true" />}
            {run.status === "failed" && <div className="console-line err">{run.error || "The run failed."}</div>}
          </>
        )}
      </div>
    </aside>
  );
}

function ConsoleItem({ item }: { item: ToolCallItem }) {
  const category = classifyTool(item.name);
  const input = item.input && typeof item.input === "object" ? (item.input as Record<string, unknown>) : {};
  const summary = formatToolSummaryLine(item.name, item.input, item.inputSummary);
  const running = item.status === "running";
  const failed = item.status === "error";

  if (category === "command") {
    const out = (item.output ?? "").replace(/\s+$/, "");
    return (
      <div className="console-block">
        <div className="console-line cmd">
          <span className="prompt">$</span> {summary.replace(/^\$\s*/, "")}
        </div>
        {out && <pre className={`console-out${failed ? " err" : ""}`}>{clip(out, 60)}</pre>}
        {running && !out && <div className="console-line dim">running…</div>}
      </div>
    );
  }

  if (category === "edit") {
    const path = String(input.file_path ?? input.path ?? input.file ?? summary);
    const oldText = typeof input.old_string === "string" ? input.old_string : "";
    const newText =
      typeof input.new_string === "string" ? input.new_string : typeof input.content === "string" ? input.content : "";
    const lines = [
      ...(oldText ? oldText.split("\n").map((l) => ({ k: "del" as const, t: l })) : []),
      ...(newText ? newText.split("\n").map((l) => ({ k: "add" as const, t: l })) : []),
    ];
    const adds = lines.filter((l) => l.k === "add").length;
    const dels = lines.filter((l) => l.k === "del").length;
    return (
      <div className="console-block">
        <div className="console-line file">
          <span className="tag">edit</span> {path}
          {(adds > 0 || dels > 0) && (
            <span className="counts">
              {adds > 0 && <span className="add">+{adds}</span>}
              {dels > 0 && <span className="del">−{dels}</span>}
            </span>
          )}
        </div>
        {lines.length > 0 && (
          <div className="console-diff">
            {lines.slice(0, 40).map((l, i) => (
              <div key={i} className={l.k}>
                <span className="sign">{l.k === "add" ? "+" : "−"}</span>
                <span className="min-w-0">{l.t || " "}</span>
              </div>
            ))}
            {lines.length > 40 && <div className="more">{lines.length - 40} more lines</div>}
          </div>
        )}
      </div>
    );
  }

  const tag = category === "read" ? "read" : category === "search" ? "search" : category === "fetch" ? "fetch" : category === "todo" ? "plan" : "tool";
  return (
    <div className="console-line file">
      <span className="tag">{tag}</span> {summary || item.name}
      {failed && <span className="counts"><span className="del">failed</span></span>}
    </div>
  );
}

function clip(text: string, maxLines: number): string {
  const lines = text.split("\n");
  if (lines.length <= maxLines) return text;
  return [...lines.slice(0, maxLines), `… ${lines.length - maxLines} more lines`].join("\n");
}
