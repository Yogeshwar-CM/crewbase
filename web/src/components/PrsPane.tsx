import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { PrDetail, PrSummary } from "../types";
import { formatRelativeTime } from "../utils";
import { DiffRenderer } from "./DiffRenderer";
import { ExternalLinkIcon, GitBranchIcon, PullRequestIcon, RefreshIcon } from "./Icons";
import { Markdown } from "./Markdown";

interface PrsPaneProps {
  cwd: string;
  onCwdChange?: (cwd: string) => void;
  onSendPrompt?: (prompt: string) => void;
}

type PrStateFilter = "open" | "merged" | "closed" | "all";

function ChecksDot({ state }: { state: PrSummary["checksState"] }) {
  if (state === "none") return null;
  const cls =
    state === "pass"
      ? "bg-emerald-400"
      : state === "fail"
        ? "bg-rose-400"
        : "bg-amber-400 animate-pulse";
  const label = state === "pass" ? "Checks passed" : state === "fail" ? "Checks failed" : "Checks running";
  return <span className={`w-2 h-2 rounded-full shrink-0 ${cls}`} title={label} />;
}

export function PrsPane({ cwd, onSendPrompt }: PrsPaneProps) {
  const [stateFilter, setStateFilter] = useState<PrStateFilter>("open");
  const [repo, setRepo] = useState<string | undefined>();
  const [prs, setPrs] = useState<PrSummary[]>([]);
  const [available, setAvailable] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [selectedNum, setSelectedNum] = useState<number | null>(null);
  const [detail, setDetail] = useState<PrDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailTab, setDetailTab] = useState<"overview" | "diff">("overview");

  const loadList = useCallback(async () => {
    if (!cwd) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.listPrs(cwd, stateFilter);
      setAvailable(res.available);
      setRepo(res.repo);
      setPrs(res.prs);
      if (res.error) setError(res.error);
      if (res.prs.length > 0) {
        setSelectedNum((prev) => (prev && res.prs.some((p) => p.number === prev) ? prev : res.prs[0].number));
      } else {
        setSelectedNum(null);
        setDetail(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load pull requests");
      setPrs([]);
    } finally {
      setLoading(false);
    }
  }, [cwd, stateFilter]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (!cwd || !selectedNum) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    api
      .getPrDetail(cwd, selectedNum)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cwd, selectedNum]);

  if (!cwd) {
    return <div className="h-full flex items-center justify-center text-xs text-fg-muted">Select a workspace to inspect pull requests.</div>;
  }

  return (
    <div className="h-full flex flex-col min-h-0 bg-app">
      {/* Sub-toolbar */}
      <div className="px-3 py-1.5 border-b border-border-subtle bg-sidebar/60 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <PullRequestIcon className="w-3.5 h-3.5 text-fg-muted shrink-0" />
          <span className="text-[11.5px] font-mono text-fg-secondary truncate">
            {repo ?? "Pull Requests"}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="inline-flex rounded-md border border-border-subtle bg-elevated p-0.5 text-[10.5px]">
            {(["open", "merged", "closed", "all"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStateFilter(st)}
                className={`px-1.5 py-0.5 rounded capitalize transition-colors ${
                  stateFilter === st ? "bg-active text-fg font-medium" : "text-fg-muted hover:text-fg"
                }`}
              >
                {st}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void loadList()}
            disabled={loading}
            title="Refresh pull requests"
            className="p-1 rounded text-fg-muted hover:text-fg hover:bg-hover transition-colors"
          >
            <RefreshIcon className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {!available && error ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 gap-1.5">
          <div className="text-xs font-medium text-fg">GitHub PRs unavailable</div>
          <p className="text-[11.5px] text-fg-muted max-w-sm m-0">{error}</p>
        </div>
      ) : prs.length === 0 && !loading ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 gap-1">
          <div className="text-xs font-medium text-fg">No {stateFilter} pull requests</div>
          <div className="text-[11px] text-fg-muted">{repo ?? cwd}</div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex">
          {/* PR List */}
          <div className="w-[240px] shrink-0 border-r border-border-subtle bg-sidebar/40 overflow-y-auto divide-y divide-border-subtle/60">
            {prs.map((pr) => {
              const active = selectedNum === pr.number;
              return (
                <button
                  key={pr.number}
                  type="button"
                  onClick={() => setSelectedNum(pr.number)}
                  className={`w-full px-3 py-2.5 text-left transition-colors ${
                    active ? "bg-active" : "hover:bg-hover"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-fg-muted">#{pr.number}</span>
                    <div className="flex items-center gap-1.5">
                      <ChecksDot state={pr.checksState} />
                      <span className="text-[10px] font-mono text-emerald-400">+{pr.additions}</span>
                      <span className="text-[10px] font-mono text-rose-400">-{pr.deletions}</span>
                    </div>
                  </div>
                  <div className="text-[12.5px] font-medium text-fg line-clamp-2 mt-0.5 leading-snug">
                    {pr.title}
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1.5 text-[10.5px] text-fg-muted">
                    <span className="truncate font-mono">{pr.author}</span>
                    <span className="shrink-0">{formatRelativeTime(pr.updatedAt)}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* PR Detail */}
          <div className="flex-1 min-w-0 flex flex-col min-h-0">
            {loadingDetail ? (
              <div className="h-full flex items-center justify-center text-xs text-fg-muted">Loading PR #{selectedNum}…</div>
            ) : detail ? (
              <>
                <div className="px-4 py-3 border-b border-border-subtle bg-surface/60 shrink-0 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono text-fg-muted">#{detail.number}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-medium uppercase ${
                            detail.state === "MERGED"
                              ? "bg-purple-500/15 text-purple-300"
                              : detail.state === "CLOSED"
                                ? "bg-rose-500/15 text-rose-300"
                                : detail.isDraft
                                  ? "bg-elevated text-fg-muted"
                                  : "bg-emerald-500/15 text-emerald-300"
                          }`}
                        >
                          {detail.isDraft ? "Draft" : detail.state}
                        </span>
                        <h2 className="text-sm font-semibold text-fg m-0 truncate">{detail.title}</h2>
                      </div>
                      <div className="flex items-center gap-2 mt-1 text-[11px] font-mono text-fg-muted flex-wrap">
                        <span className="inline-flex items-center gap-1">
                          <GitBranchIcon className="w-3 h-3" />
                          {detail.headRefName} → {detail.baseRefName}
                        </span>
                        <span>·</span>
                        <span>{detail.changedFiles} files</span>
                        <span className="text-emerald-400">+{detail.additions}</span>
                        <span className="text-rose-400">-{detail.deletions}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {onSendPrompt && (
                        <button
                          type="button"
                          onClick={() =>
                            onSendPrompt(
                              `Review GitHub PR #${detail.number} ("${detail.title}") in \`${cwd}\` (${detail.url}). Check the diff for bugs, edge cases, and test gaps.`,
                            )
                          }
                          className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-accent hover:bg-accent-hover text-accent-fg transition-colors"
                        >
                          Review with bot
                        </button>
                      )}
                      {detail.url && (
                        <a
                          href={detail.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 rounded-md bg-elevated hover:bg-hover border border-border-subtle text-fg-secondary hover:text-fg transition-colors"
                          title="Open on GitHub"
                        >
                          <ExternalLinkIcon className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 pt-1">
                    {(
                      [
                        { id: "overview", label: "Overview" },
                        { id: "diff", label: `Diff (${detail.changedFiles})` },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setDetailTab(t.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                          detailTab === t.id
                            ? "bg-active text-fg"
                            : "text-fg-muted hover:text-fg hover:bg-hover"
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                {detailTab === "diff" ? (
                  <div className="flex-1 min-h-0">
                    <DiffRenderer diff={detail.diff} emptyMessage="Empty PR diff." />
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    <div className="p-3.5 rounded-lg bg-surface border border-border-subtle">
                      {detail.body ? (
                        <Markdown text={detail.body} />
                      ) : (
                        <span className="text-xs text-fg-muted italic">No description provided.</span>
                      )}
                    </div>

                    {detail.checks.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                          Checks ({detail.checks.length})
                        </div>
                        <div className="rounded-lg border border-border-subtle bg-surface divide-y divide-border-subtle">
                          {detail.checks.map((ch, i) => {
                            const ok = ch.conclusion === "SUCCESS" || ch.conclusion === "NEUTRAL" || ch.conclusion === "SKIPPED";
                            const fail = ch.conclusion === "FAILURE" || ch.conclusion === "ERROR" || ch.conclusion === "CANCELLED";
                            return (
                              <div key={i} className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`w-2 h-2 rounded-full shrink-0 ${
                                      ok ? "bg-emerald-400" : fail ? "bg-rose-400" : "bg-amber-400"
                                    }`}
                                  />
                                  <span className="font-mono text-[11.5px] text-fg truncate">{ch.name}</span>
                                </div>
                                <span className="text-[10.5px] font-mono text-fg-muted uppercase shrink-0">
                                  {ch.conclusion || ch.status}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {detail.comments.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                          Comments ({detail.comments.length})
                        </div>
                        {detail.comments.map((cm, i) => (
                          <div key={i} className="p-3 rounded-lg bg-surface border border-border-subtle space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-fg-muted">
                              <span className="font-mono font-medium text-fg-secondary">{cm.author}</span>
                              <span>{formatRelativeTime(cm.createdAt)}</span>
                            </div>
                            <Markdown text={cm.body} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-fg-muted">
                Select a pull request to view details.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
