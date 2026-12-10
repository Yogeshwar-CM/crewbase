import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { DiffFileEntry, RepoDiffSummary } from "../types";
import { DiffRenderer } from "./DiffRenderer";
import { GitBranchIcon, RefreshIcon } from "./Icons";

interface DiffPaneProps {
  cwd: string;
  onCwdChange?: (cwd: string) => void;
  onSendPrompt?: (prompt: string) => void;
}

const STATUS_BADGE: Record<DiffFileEntry["status"], { label: string; cls: string }> = {
  modified: { label: "M", cls: "text-amber-400 bg-amber-400/10 border-amber-400/25" },
  added: { label: "A", cls: "text-emerald-400 bg-emerald-400/10 border-emerald-400/25" },
  deleted: { label: "D", cls: "text-rose-400 bg-rose-400/10 border-rose-400/25" },
  renamed: { label: "R", cls: "text-sky-400 bg-sky-400/10 border-sky-400/25" },
  untracked: { label: "U", cls: "text-zinc-300 bg-zinc-400/10 border-zinc-400/25" },
};

export function DiffPane({ cwd, onSendPrompt }: DiffPaneProps) {
  const [summary, setSummary] = useState<RepoDiffSummary | null>(null);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [stagedOnly, setStagedOnly] = useState(false);
  const [diffText, setDiffText] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    if (!cwd) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.getDiffSummary(cwd);
      setSummary(data);
      if (data.files.length > 0) {
        setSelectedFile((prev) => (prev && data.files.some((f) => f.path === prev) ? prev : data.files[0].path));
      } else {
        setSelectedFile(null);
        setDiffText("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load git diff");
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, [cwd]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    if (!cwd || !summary?.isGitRepo) return;
    if (!selectedFile && summary.files.length === 0) {
      setDiffText("");
      return;
    }
    let cancelled = false;
    setLoadingDiff(true);
    api
      .getFileDiff(cwd, selectedFile ?? undefined, stagedOnly)
      .then((res) => {
        if (!cancelled) setDiffText(res.diff);
      })
      .catch((err) => {
        if (!cancelled) setDiffText(`Error: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        if (!cancelled) setLoadingDiff(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cwd, summary?.isGitRepo, summary?.files.length, selectedFile, stagedOnly]);

  if (!cwd) {
    return <div className="h-full flex items-center justify-center text-xs text-fg-muted">Select a workspace to inspect git diffs.</div>;
  }

  return (
    <div className="h-full flex flex-col min-h-0 bg-app">
      {/* Sub-toolbar */}
      <div className="px-3 py-1.5 border-b border-border-subtle bg-sidebar/60 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {summary?.isGitRepo && (
            <>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-elevated border border-border-subtle text-[11px] font-mono text-fg-secondary">
                <GitBranchIcon className="w-3 h-3 text-fg-muted" />
                <span className="truncate max-w-[140px]">{summary.branch}</span>
              </span>
              <span className="text-[11px] font-mono text-fg-muted">
                {summary.files.length} {summary.files.length === 1 ? "file" : "files"}
              </span>
              {(summary.totalAdditions > 0 || summary.totalDeletions > 0) && (
                <span className="text-[11px] font-mono flex items-center gap-1.5">
                  <span className="text-emerald-400">+{summary.totalAdditions}</span>
                  <span className="text-rose-400">-{summary.totalDeletions}</span>
                </span>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {summary?.isGitRepo && summary.files.length > 0 && (
            <>
              <div className="inline-flex rounded-md border border-border-subtle bg-elevated p-0.5 text-[10.5px]">
                <button
                  type="button"
                  onClick={() => setStagedOnly(false)}
                  className={`px-1.5 py-0.5 rounded transition-colors ${
                    !stagedOnly ? "bg-active text-fg font-medium" : "text-fg-muted hover:text-fg"
                  }`}
                >
                  Working
                </button>
                <button
                  type="button"
                  onClick={() => setStagedOnly(true)}
                  className={`px-1.5 py-0.5 rounded transition-colors ${
                    stagedOnly ? "bg-active text-fg font-medium" : "text-fg-muted hover:text-fg"
                  }`}
                >
                  Staged
                </button>
              </div>
              {onSendPrompt && selectedFile && (
                <button
                  type="button"
                  onClick={() =>
                    onSendPrompt(`Review my current git diff in \`${selectedFile}\` (workspace: \`${cwd}\`) for bugs, regressions, and missing tests.`)
                  }
                  className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-elevated hover:bg-hover border border-border-subtle text-fg-secondary hover:text-fg transition-colors"
                >
                  Review with bot
                </button>
              )}
            </>
          )}
          <button
            type="button"
            onClick={() => void loadSummary()}
            disabled={loading}
            title="Refresh git status"
            className="p-1 rounded text-fg-muted hover:text-fg hover:bg-hover transition-colors disabled:opacity-40"
          >
            <RefreshIcon className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {error ? (
        <div className="p-6 text-xs text-danger-text">{error}</div>
      ) : summary && !summary.isGitRepo ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 gap-1.5">
          <div className="text-xs font-medium text-fg">Not a git repository</div>
          <div className="text-[11px] font-mono text-fg-muted max-w-sm truncate">{cwd}</div>
        </div>
      ) : summary && summary.files.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 gap-1">
          <div className="text-xs font-medium text-fg">Working tree clean</div>
          <div className="text-[11px] text-fg-muted">No unstaged or staged changes on {summary.branch}.</div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex">
          {/* Changed file list */}
          <div className="w-[210px] shrink-0 border-r border-border-subtle bg-sidebar/40 overflow-y-auto py-1">
            {summary?.files.map((f) => {
              const badge = STATUS_BADGE[f.status];
              const active = selectedFile === f.path;
              const name = f.path.split("/").pop() ?? f.path;
              const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
              return (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setSelectedFile(f.path)}
                  title={f.path}
                  className={`w-full px-2.5 py-1.5 flex items-center gap-2 text-left transition-colors ${
                    active ? "bg-active text-fg" : "text-fg-secondary hover:bg-hover hover:text-fg"
                  }`}
                >
                  <span className={`w-4 h-4 rounded border text-[10px] font-mono font-semibold flex items-center justify-center shrink-0 ${badge.cls}`}>
                    {badge.label}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] font-mono truncate">{name}</div>
                    {dir && <div className="text-[10px] font-mono text-fg-muted truncate">{dir}</div>}
                  </div>
                  <div className="text-[10px] font-mono shrink-0 flex items-center gap-1">
                    {f.additions > 0 && <span className="text-emerald-400">+{f.additions}</span>}
                    {f.deletions > 0 && <span className="text-rose-400">-{f.deletions}</span>}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Diff content */}
          <div className="flex-1 min-w-0 min-h-0 relative">
            {loadingDiff ? (
              <div className="h-full flex items-center justify-center text-xs text-fg-muted">Loading diff…</div>
            ) : (
              <DiffRenderer
                diff={diffText}
                emptyMessage={stagedOnly ? "No staged changes for this file." : "No diff output for this file."}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
