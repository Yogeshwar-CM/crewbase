import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { CheckCircle2, GitBranch, RefreshCw, Search, X } from "lucide-react";
import { api } from "../api";
import type { DiffFileEntry, RepoDiffSummary } from "../types";
import { DiffRenderer } from "./DiffRenderer";
import { BotActionMenu } from "./tools/BotActionMenu";
import { fuzzyMatch } from "./tools/fuzzy";
import { ToolToolbar } from "./tools/ToolToolbar";
import { EmptyState, IconButton, Input, SegmentedControl, Spinner, cn } from "./ui";

interface DiffPaneProps {
  cwd: string;
  onCwdChange?: (cwd: string) => void;
  onSendPrompt?: (prompt: string) => void;
}

type DiffScope = "working" | "staged";

const STATUS_BADGE: Record<DiffFileEntry["status"], { label: string; cls: string }> = {
  modified: {
    label: "M",
    cls: "text-warning-text bg-warning-soft border-warning-border",
  },
  added: {
    label: "A",
    cls: "text-success-text bg-success-soft border-success-border",
  },
  deleted: {
    label: "D",
    cls: "text-danger-text bg-danger-soft border-danger-border",
  },
  renamed: {
    label: "R",
    cls: "text-brand-fg bg-brand-soft border-brand/30",
  },
  untracked: {
    label: "U",
    cls: "text-secondary bg-elevated border-default",
  },
};

export function DiffPane({ cwd, onCwdChange }: DiffPaneProps) {
  const [summary, setSummary] = useState<RepoDiffSummary | null>(null);
  const [scope, setScope] = useState<DiffScope>("working");
  const [fileFilter, setFileFilter] = useState("");
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [diffText, setDiffText] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement>(null);

  const stagedOnly = scope === "staged";

  const loadSummary = useCallback(async () => {
    if (!cwd) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.getDiffSummary(cwd);
      setSummary(data);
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

  const scopedFiles = useMemo(() => {
    if (!summary?.files) return [];
    if (stagedOnly) return summary.files.filter((f) => f.staged);
    return summary.files;
  }, [summary?.files, stagedOnly]);

  const visibleFiles = useMemo(() => {
    const q = fileFilter.trim();
    if (!q) return scopedFiles;
    return scopedFiles
      .map((f) => ({ file: f, match: fuzzyMatch(q, f.path) }))
      .filter((x): x is { file: DiffFileEntry; match: NonNullable<typeof x.match> } => x.match !== null)
      .sort((a, b) => b.match.score - a.match.score)
      .map((x) => x.file);
  }, [scopedFiles, fileFilter]);

  useEffect(() => {
    if (visibleFiles.length === 0) {
      setSelectedFile(null);
      setDiffText("");
      return;
    }
    setSelectedFile((prev) =>
      prev && visibleFiles.some((f) => f.path === prev) ? prev : visibleFiles[0].path,
    );
  }, [visibleFiles]);

  useEffect(() => {
    if (!cwd || !summary?.isGitRepo || !selectedFile) {
      setDiffText("");
      setTruncated(false);
      return;
    }
    let cancelled = false;
    setLoadingDiff(true);
    api
      .getFileDiff(cwd, selectedFile, stagedOnly)
      .then((res) => {
        if (!cancelled) {
          setDiffText(res.diff);
          setTruncated(res.truncated);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setDiffText(`Error: ${err instanceof Error ? err.message : String(err)}`);
          setTruncated(false);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDiff(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cwd, summary?.isGitRepo, selectedFile, stagedOnly]);

  const moveSelection = useCallback(
    (delta: number) => {
      if (visibleFiles.length === 0) return;
      const idx = selectedFile ? visibleFiles.findIndex((f) => f.path === selectedFile) : -1;
      const nextIdx =
        idx < 0
          ? delta > 0
            ? 0
            : visibleFiles.length - 1
          : Math.max(0, Math.min(visibleFiles.length - 1, idx + delta));
      const nextPath = visibleFiles[nextIdx]?.path;
      if (nextPath) {
        setSelectedFile(nextPath);
        const btn = listRef.current?.querySelector<HTMLElement>(
          `[data-diff-path="${CSS.escape(nextPath)}"]`,
        );
        btn?.scrollIntoView({ block: "nearest" });
      }
    },
    [visibleFiles, selectedFile],
  );

  const handleListKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveSelection(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveSelection(-1);
    }
  };

  const buildReviewPrompt = async (): Promise<string> => {
    const scopeLabel = stagedOnly ? "staged diff" : "working tree diff";
    const targetLabel = selectedFile
      ? `\`${selectedFile}\` (${scopeLabel})`
      : `${scopeLabel} in \`${cwd}\``;
    let payloadDiff = diffText;
    if (!payloadDiff && cwd) {
      try {
        const full = await api.getFileDiff(cwd, selectedFile ?? undefined, stagedOnly);
        payloadDiff = full.diff;
      } catch {
        payloadDiff = "";
      }
    }
    const maxChars = 7500;
    const clipped =
      payloadDiff.length > maxChars
        ? `${payloadDiff.slice(0, maxChars)}\n... (diff truncated)`
        : payloadDiff;

    if (!clipped.trim()) {
      return `Please review my ${targetLabel} in workspace \`${cwd}\` (branch \`${summary?.branch ?? "HEAD"}\`) for bugs, regressions, and missing tests.`;
    }
    return `Please review my ${targetLabel} in workspace \`${cwd}\` (branch \`${summary?.branch ?? "HEAD"}\`) for bugs, regressions, edge cases, and missing tests:\n\n\`\`\`diff\n${clipped}\n\`\`\``;
  };

  const stats = useMemo(() => {
    const filesCount = scopedFiles.length;
    if (!stagedOnly && summary) {
      return {
        filesCount,
        additions: summary.totalAdditions,
        deletions: summary.totalDeletions,
      };
    }
    return {
      filesCount,
      additions: scopedFiles.reduce((acc, f) => acc + f.additions, 0),
      deletions: scopedFiles.reduce((acc, f) => acc + f.deletions, 0),
    };
  }, [scopedFiles, stagedOnly, summary]);

  const toolbarLeft = summary?.isGitRepo ? (
    <>
      <span
        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] bg-elevated border border-subtle text-[11px] font-mono text-secondary shrink-0"
        title={`Branch: ${summary.branch}`}
      >
        <GitBranch size={11.5} strokeWidth={1.75} className="text-muted shrink-0" />
        <span className="truncate max-w-[120px]">{summary.branch}</span>
      </span>

      <span className="text-[11px] font-mono text-muted tabular-nums shrink-0">
        {stats.filesCount} {stats.filesCount === 1 ? "file" : "files"}
      </span>

      {(stats.additions > 0 || stats.deletions > 0) && (
        <span className="text-[11px] font-mono tabular-nums inline-flex items-center gap-1.5 shrink-0">
          <span className="text-success-text">+{stats.additions}</span>
          <span className="text-danger-text">-{stats.deletions}</span>
        </span>
      )}
    </>
  ) : null;

  const toolbarRight = (
    <>
      {summary?.isGitRepo && (
        <SegmentedControl<DiffScope>
          aria-label="Diff scope"
          size="sm"
          value={scope}
          onChange={setScope}
          options={[
            { value: "working", label: "Working" },
            { value: "staged", label: "Staged" },
          ]}
        />
      )}

      {summary?.isGitRepo && summary.files.length > 0 && (
        <BotActionMenu
          label="Review with bot"
          variant="secondary"
          buildPrompt={buildReviewPrompt}
        />
      )}

      <IconButton
        label="Refresh git diff"
        tooltip="Refresh git status"
        size="xs"
        disabled={loading || !cwd}
        onClick={() => void loadSummary()}
        icon={
          <RefreshCw
            size={13.5}
            strokeWidth={1.75}
            className={loading ? "animate-spin motion-reduce:animate-none" : undefined}
          />
        }
      />
    </>
  );

  return (
    <div className="h-full flex flex-col min-h-0 bg-app">
      <ToolToolbar
        cwd={cwd}
        onCwdChange={onCwdChange}
        left={toolbarLeft}
        right={toolbarRight}
      />

      {!cwd ? (
        <div className="flex-1 flex items-center justify-center">
          <EmptyState
            icon={<GitBranch size={22} strokeWidth={1.75} />}
            title="Select a workspace"
            description="Choose a bot workspace or custom path in the toolbar to inspect git changes."
          />
        </div>
      ) : error ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <EmptyState
            title="Couldn't load git diff"
            description={error}
            action={
              <button
                type="button"
                onClick={() => void loadSummary()}
                className="text-ui-sm text-brand-fg hover:underline cursor-pointer"
              >
                Retry
              </button>
            }
          />
        </div>
      ) : summary && !summary.isGitRepo ? (
        <div className="flex-1 flex items-center justify-center">
          <EmptyState
            icon={<GitBranch size={22} strokeWidth={1.75} />}
            title="Not a git repository"
            description={<span className="font-mono text-[11.5px]">{cwd}</span>}
          />
        </div>
      ) : summary && summary.files.length === 0 ? (
        <div className="flex-1 flex items-center justify-center">
          <EmptyState
            icon={<CheckCircle2 size={24} strokeWidth={1.75} className="text-success-text" />}
            title="Working tree clean"
            description={
              <span>
                No unstaged or staged changes on{" "}
                <span className="font-mono text-primary">{summary.branch}</span>.
              </span>
            }
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex">
          {/* Left: filterable file list with keyboard ↑/↓ */}
          <div className="w-[232px] shrink-0 border-r border-subtle bg-sidebar/35 flex flex-col min-h-0">
            <div className="p-2 border-b border-subtle shrink-0">
              <Input
                size="sm"
                value={fileFilter}
                onChange={(e) => setFileFilter(e.target.value)}
                onKeyDown={handleListKeyDown}
                placeholder="Filter files…"
                aria-label="Filter changed files"
                leftIcon={<Search size={12.5} strokeWidth={1.75} />}
                rightElement={
                  fileFilter ? (
                    <button
                      type="button"
                      onClick={() => setFileFilter("")}
                      aria-label="Clear filter"
                      className="text-muted hover:text-primary cursor-pointer"
                    >
                      <X size={12} strokeWidth={1.75} />
                    </button>
                  ) : undefined
                }
              />
            </div>

            <div
              ref={listRef}
              tabIndex={0}
              role="listbox"
              aria-label="Changed files"
              onKeyDown={handleListKeyDown}
              className="flex-1 overflow-y-auto py-1 outline-none"
            >
              {visibleFiles.length === 0 ? (
                <div className="px-3 py-6 text-center text-ui-sm text-muted">
                  {stagedOnly
                    ? "No staged changes."
                    : "No matching files."}
                </div>
              ) : (
                visibleFiles.map((f) => {
                  const badge = STATUS_BADGE[f.status];
                  const active = selectedFile === f.path;
                  const name = f.path.split("/").pop() ?? f.path;
                  const dir = f.path.includes("/")
                    ? f.path.slice(0, f.path.lastIndexOf("/"))
                    : "";

                  return (
                    <button
                      key={f.path}
                      type="button"
                      role="option"
                      aria-selected={active}
                      data-diff-path={f.path}
                      onClick={() => setSelectedFile(f.path)}
                      title={f.path}
                      className={cn(
                        "w-full px-2.5 py-1.5 flex items-center gap-2 text-left transition-colors duration-[90ms] cursor-pointer",
                        active
                          ? "bg-active text-primary"
                          : "text-secondary hover:bg-hover hover:text-primary",
                      )}
                    >
                      <span
                        className={cn(
                          "w-4 h-4 rounded-[4px] border text-[10px] font-mono font-semibold flex items-center justify-center shrink-0",
                          badge.cls,
                        )}
                      >
                        {badge.label}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[12px] font-mono truncate leading-tight">{name}</div>
                        {dir && (
                          <div className="text-[10.5px] font-mono text-muted truncate leading-tight mt-0.5">
                            {dir}
                          </div>
                        )}
                      </div>
                      <div className="text-[10.5px] font-mono tabular-nums shrink-0 flex items-center gap-1">
                        {f.additions > 0 && (
                          <span className="text-success-text">+{f.additions}</span>
                        )}
                        {f.deletions > 0 && (
                          <span className="text-danger-text">-{f.deletions}</span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Diff viewer */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col">
            {loadingDiff ? (
              <div className="h-full flex items-center justify-center gap-2 text-ui-sm text-muted bg-code-bg">
                <Spinner size={14} />
                <span>Loading diff…</span>
              </div>
            ) : (
              <>
                {truncated && (
                  <div className="px-3 py-1 bg-warning-soft border-b border-warning-border text-[11px] text-warning-text shrink-0">
                    Diff output exceeded 1 MB and was truncated.
                  </div>
                )}
                <div className="flex-1 min-h-0">
                  <DiffRenderer
                    diff={diffText}
                    cwd={cwd}
                    filePath={selectedFile ?? undefined}
                    emptyMessage={
                      stagedOnly
                        ? "No staged changes for this file."
                        : "No diff output for this file."
                    }
                  />
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
