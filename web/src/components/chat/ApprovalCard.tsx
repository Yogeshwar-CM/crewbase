import { memo, useEffect, useState } from "react";
import { Check, ChevronDown, ChevronRight, ShieldAlert, X } from "lucide-react";
import type { ApprovalDecision, ApprovalRequest, Bot } from "../../types";
import { Orb, botHue } from "../Orb";
import { classifyTool } from "./toolMeta";

export interface ApprovalCardProps {
  approval: ApprovalRequest;
  bot?: Bot;
  onDecide: (approvalId: string, decision: ApprovalDecision) => Promise<void>;
}

/**
 * Inline chat prompt for tool/command approvals requested by a warm CLI session.
 * Unanswered or failed approvals are automatically denied by the server.
 */
export const ApprovalCard = memo(function ApprovalCard({
  approval,
  bot,
  onDecide,
}: ApprovalCardProps) {
  const [submitting, setSubmitting] = useState<ApprovalDecision | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const isCommand = classifyTool(approval.tool) === "command";
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!approval.expiresAt) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [approval.expiresAt]);
  const secondsLeft = approval.expiresAt
    ? Math.max(0, Math.round((new Date(approval.expiresAt).getTime() - nowMs) / 1000))
    : null;

  const handle = async (decision: ApprovalDecision) => {
    if (submitting) return;
    setSubmitting(decision);
    try {
      await onDecide(approval.id, decision);
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div
      role="region"
      aria-label={`Approval requested by ${bot?.name ?? "bot"}`}
      data-approval-id={approval.id}
      className="approval-card rounded-[10px] px-3.5 py-3 space-y-2.5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          {bot ? (
            <Orb seed={bot.handle} hue={botHue(bot)} size={22} state="idle" />
          ) : (
            <ShieldAlert size={15} strokeWidth={1.75} className="text-warning-text shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center flex-wrap gap-2 text-[12.5px]">
              <span className="font-medium text-primary">
                {bot ? `${bot.name} wants to ${isCommand ? "run a command" : "use " + approval.tool}` : "Approval requested"}
              </span>
              <span className="font-mono text-[11px] text-muted">{approval.tool}</span>
            </div>
            <div className="font-mono text-[12.5px] text-primary bg-code-bg border border-subtle rounded-[7px] px-3 py-2 break-all whitespace-pre-wrap max-h-60 overflow-auto">
              {isCommand && <span className="text-brand-fg select-none">$ </span>}
              {approval.summary}
            </div>
            {approval.note && (
              <div className="text-[11.5px] text-muted break-words">
                {bot?.name ?? "The bot"} says: {approval.note}
              </div>
            )}
          </div>
        </div>
      </div>

      {approval.input != null && typeof approval.input === "object" && Object.keys(approval.input as object).length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowRaw((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-secondary transition-colors cursor-pointer"
          >
            {showRaw ? <ChevronDown size={12} strokeWidth={1.75} /> : <ChevronRight size={12} strokeWidth={1.75} />}
            <span>Details</span>
          </button>
          {showRaw && (
            <pre className="mt-1.5 max-h-40 overflow-auto rounded-[6px] bg-code-bg border border-subtle p-2 font-mono text-[11px] text-secondary m-0">
              {JSON.stringify(approval.input, null, 2)}
            </pre>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="text-[11px] text-muted tabular-nums">
          {secondsLeft !== null
            ? `Denied automatically in ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`
            : "Denied automatically if nobody answers"}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={submitting !== null}
            onClick={() => void handle("deny")}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] bg-transparent hover:bg-danger-soft text-secondary hover:text-danger-text border border-default hover:border-danger-border text-[12px] font-medium transition-colors disabled:opacity-45 cursor-pointer"
          >
            <X size={13} strokeWidth={1.75} />
            <span>{submitting === "deny" ? "Denying…" : "Deny"}</span>
          </button>
          <button
            type="button"
            disabled={submitting !== null}
            onClick={() => void handle("allow")}
            className="approval-allow inline-flex items-center gap-1 h-7 px-3 rounded-[6px] text-[12px] font-medium transition-colors disabled:opacity-45 cursor-pointer"
          >
            <Check size={13} strokeWidth={2} />
            <span>{submitting === "allow" ? "Allowing…" : "Allow once"}</span>
          </button>
        </div>
      </div>
    </div>
  );
});
