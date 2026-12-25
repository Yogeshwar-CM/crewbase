import { useEffect, useState } from "react";
import type { WhatsNew } from "../types";
import { Markdown } from "./Markdown";
import { Modal } from "./Modal";

const NPM_UPDATE = "npm i -g crewbase@latest";

const GH = String.raw`https://github\.com/[\w.-]+/[\w.-]+`;

/** GitHub's generated notes, made readable: short #12 links instead of long URLs. */
export function tidyNotes(md: string): string {
  return md
    .replace(new RegExp(String.raw` by @[\w-]+ in (${GH}/pull/(\d+))`, "g"), " ([#$2]($1))")
    .replace(new RegExp(String.raw`(^|[^(\[])(${GH}/(?:pull|issues)/(\d+))`, "g"), "$1[#$3]($2)")
    .replace(new RegExp(String.raw`(^|[^(\[])(${GH}/compare/\S+)`, "g"), "$1[every change]($2)")
    .replace(/^\*\*Full Changelog\*\*: /m, "**Full list:** ");
}

/** "Update ready" before updating, and "What's new" once after. */
export function WhatsNewDialog({
  whatsNew,
  current,
  onClose,
}: {
  whatsNew: WhatsNew;
  current: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const isDesktop = Boolean(window.crewbaseDesktop?.isDesktop);
  const isUpdate = whatsNew.mode === "update";
  const notes = tidyNotes(whatsNew.notes.trim());

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1400);
    return () => window.clearTimeout(t);
  }, [copied]);

  const copy = () => {
    void navigator.clipboard?.writeText(NPM_UPDATE).then(() => setCopied(true), () => undefined);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={isUpdate ? `Crewbase ${whatsNew.version} is out` : `What's new in ${whatsNew.version}`}
      subtitle={isUpdate ? `You have ${current}. Your bots and chats stay as they are.` : "Thanks for updating."}
      maxWidthClass="max-w-lg"
    >
      <div className="p-5 space-y-4">
        <div className="max-h-[50vh] overflow-y-auto rounded-lg bg-elevated/50 border border-border-subtle px-4 py-3 text-sm">
          {notes ? <Markdown text={notes} /> : <p className="m-0 text-fg-muted">No release notes for this version.</p>}
        </div>

        {isUpdate && !isDesktop && (
          <div className="flex items-center gap-2 text-xs text-fg-secondary">
            <span>Update with</span>
            <code className="px-1.5 py-0.5 rounded bg-code-bg border border-border-subtle font-mono text-[11.5px] text-fg select-all">
              {NPM_UPDATE}
            </code>
            <button
              type="button"
              onClick={copy}
              className="px-1.5 py-0.5 rounded bg-elevated hover:bg-hover border border-border-subtle text-[11px] transition-colors"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          {isUpdate ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 rounded-lg text-sm text-fg-secondary hover:bg-hover transition-colors"
              >
                Later
              </button>
              {whatsNew.url && (
                <a
                  href={whatsNew.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg btn-plate bg-accent hover:bg-accent-hover text-accent-fg text-sm font-medium transition-colors"
                >
                  {isDesktop ? "Download the update" : "Open release page"}
                </a>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg btn-plate bg-accent hover:bg-accent-hover text-accent-fg text-sm font-medium transition-colors"
            >
              Got it
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
