import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  GitBranch,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  RefreshCw,
  Terminal,
  XCircle,
} from "lucide-react";
import { api } from "../api";
import type { PrDetail, PrSummary } from "../types";
import { formatRelativeTime, isSafeHref } from "../utils";
import { DiffRenderer } from "./DiffRenderer";
import { Markdown } from "./Markdown";
import { BotActionMenu } from "./tools/BotActionMenu";
import { ToolToolbar } from "./tools/ToolToolbar";
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  SegmentedControl,
  Spinner,
  cn,
  type BadgeVariant,
} from "./ui";

interface PrsPaneProps {
  cwd: string;
  onCwdChange?: (cwd: string) => void;
  onSendPrompt?: (prompt: string) => void;
}

type PrStateFilter = "open" | "merged" | "closed" | "all";
type PrDetailTab = "overview" | "checks" | "diff";

function ChecksDot({ state }: { state: PrSummary["checksState"] }) {
  if (state === "none") return null;
  const cls =
    state === "pass"
      ? "bg-success"
      : state === "fail"
        ? "bg-danger"
        : "bg-warning animate-pulse motion-reduce:animate-none";
  const label =
    state === "pass"
      ? "Checks passing"
      : state === "fail"
        ? "Checks failing"
        : "Checks pending";
  return (
    <span
      className={cn("w-2 h-2 rounded-full shrink-0", cls)}
      title={label}
      aria-label={label}
    />
  );
}

function getPrStateMeta(pr: Pick<PrSummary, "state" | "isDraft">): {
  label: string;
  variant: BadgeVariant;
} {
  if (pr.isDraft) return { label: "Draft", variant: "neutral" };
  const upper = pr.state.toUpperCase();
  if (upper === "MERGED") return { label: "Merged", variant: "brand" };
  if (upper === "CLOSED") return { label: "Closed", variant: "danger" };
  return { label: "Open", variant: "success" };
}

function getReviewMeta(decision: string): { label: string; variant: BadgeVariant } | null {
  switch (decision.toUpperCase()) {
    case "APPROVED":
      return { label: "Approved", variant: "success" };
    case "CHANGES_REQUESTED":
      return { label: "Changes requested", variant: "danger" };
    case "REVIEW_REQUIRED":
      return { label: "Review required", variant: "warning" };
    default:
      return null;
  }
}

function CopyableCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(command);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  return (
    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[6px] bg-code-bg border border-default font-mono text-[11.5px] text-primary">
      <span className="inline-flex items-center gap-2 min-w-0 truncate">
        <Terminal size={12} strokeWidth={1.75} className="text-muted shrink-0" />
        <span className="truncate select-all">{command}</span>
      </span>
      <IconButton
        label={`Copy command: ${command}`}
        size="xs"
        onClick={handleCopy}
        icon={
          copied ? (
            <Check size={12} strokeWidth={1.75} className="text-success-text" />
          ) : (
            <Copy size={12} strokeWidth={1.75} />
          )
        }
      />
    </div>
  );
}

export function PrsPane({ cwd, onCwdChange }: PrsPaneProps) {
  const [stateFilter, setStateFilter] = useState<PrStateFilter>("open");
  const [repo, setRepo] = useState<string | undefined>();
  const [prs, setPrs] = useState<PrSummary[]>([]);
  const [available, setAvailable] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [selectedNum, setSelectedNum] = useState<number | null>(null);
  const [detail, setDetail] = useState<PrDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailTab, setDetailTab] = useState<PrDetailTab>("overview");

  const listRef = useRef<HTMLDivElement>(null);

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
        setSelectedNum((prev) =>
          prev && res.prs.some((p) => p.number === prev) ? prev : res.prs[0].number,
        );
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

  const handleListKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (prs.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const delta = e.key === "ArrowDown" ? 1 : -1;
      const idx = selectedNum ? prs.findIndex((p) => p.number === selectedNum) : -1;
      const nextIdx =
        idx < 0
          ? delta > 0
            ? 0
            : prs.length - 1
          : Math.max(0, Math.min(prs.length - 1, idx + delta));
      const nextNum = prs[nextIdx]?.number;
      if (nextNum) {
        setSelectedNum(nextNum);
        const btn = listRef.current?.querySelector<HTMLElement>(
          `[data-pr-num="${nextNum}"]`,
        );
        btn?.scrollIntoView({ block: "nearest" });
      }
    }
  };

  const checkSummary = useMemo(() => {
    if (!detail) return { pass: 0, fail: 0, pending: 0 };
    let pass = 0;
    let fail = 0;
    let pending = 0;
    for (const ch of detail.checks) {
      const conclusion = ch.conclusion.toUpperCase();
      const status = ch.status.toUpperCase();
      if (["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED"].includes(conclusion)) {
        fail += 1;
      } else if (
        conclusion === "SUCCESS" ||
        conclusion === "NEUTRAL" ||
        conclusion === "SKIPPED"
      ) {
        pass += 1;
      } else if (status === "COMPLETED" && !conclusion) {
        pass += 1;
      } else {
        pending += 1;
      }
    }
    return { pass, fail, pending };
  }, [detail]);

  const fixHints = useMemo(() => {
    if (!error) return { title: "", commands: [] as string[] };
    const lower = error.toLowerCase();
    const commands: string[] = [];
    if (lower.includes("not installed") || lower.includes("enoent")) {
      commands.push("brew install gh", "gh auth login");
      return { title: "GitHub CLI (gh) not installed", commands };
    }
    if (lower.includes("auth") || lower.includes("login") || lower.includes("logged in")) {
      commands.push("gh auth login");
      return { title: "GitHub CLI authentication required", commands };
    }
    if (lower.includes("no github repository")) {
      commands.push("gh auth status", "git remote -v");
      return { title: "No GitHub repository detected", commands };
    }
    return { title: "GitHub PRs unavailable", commands };
  }, [error]);

  const buildPrReviewPrompt = (): string => {
    if (!detail) return `Inspect pull requests in \`${cwd}\`.`;
    const maxDiff = 6000;
    const clippedDiff =
      detail.diff.length > maxDiff
        ? `${detail.diff.slice(0, maxDiff)}\n... (diff truncated)`
        : detail.diff;
    return [
      `Please review GitHub PR #${detail.number} ("${detail.title}") in \`${cwd}\` (${detail.url}).`,
      `Branches: \`${detail.headRefName}\` → \`${detail.baseRefName}\` (${detail.changedFiles} files, +${detail.additions}/-${detail.deletions}).`,
      `Check for bugs, regressions, edge cases, and missing tests.`,
      clippedDiff.trim() ? `\n\`\`\`diff\n${clippedDiff}\n\`\`\`` : "",
    ]
      .filter(Boolean)
      .join("\n");
  };

  const toolbarLeft = (
    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-mono text-secondary truncate">
      <GitPullRequest size={12.5} strokeWidth={1.75} className="text-muted shrink-0" />
      <span className="truncate">{repo ?? "Pull Requests"}</span>
    </span>
  );

  const toolbarRight = (
    <>
      <SegmentedControl<PrStateFilter>
        aria-label="Pull request state filter"
        size="sm"
        value={stateFilter}
        onChange={setStateFilter}
        options={[
          { value: "open", label: "Open" },
          { value: "merged", label: "Merged" },
          { value: "closed", label: "Closed" },
          { value: "all", label: "All" },
        ]}
      />
      <IconButton
        label="Refresh pull requests"
        tooltip="Refresh PRs"
        size="xs"
        disabled={loading || !cwd}
        onClick={() => void loadList()}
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
            icon={<GitPullRequest size={22} strokeWidth={1.75} />}
            title="Select a workspace"
            description="Choose a bot workspace or custom path in the toolbar to inspect GitHub pull requests."
          />
        </div>
      ) : !available && error ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md space-y-4 text-center">
            <EmptyState
              compact
              icon={<GitPullRequestClosed size={22} strokeWidth={1.75} />}
              title={fixHints.title || "GitHub PRs unavailable"}
              description={error}
            />
            {fixHints.commands.length > 0 && (
              <div className="space-y-1.5 text-left">
                {fixHints.commands.map((cmd) => (
                  <CopyableCommand key={cmd} command={cmd} />
                ))}
              </div>
            )}
            <div className="flex justify-center">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<RefreshCw size={12.5} strokeWidth={1.75} />}
                onClick={() => void loadList()}
              >
                Retry
              </Button>
            </div>
          </div>
        </div>
      ) : loading && prs.length === 0 ? (
        <div className="flex-1 flex items-center justify-center gap-2 text-ui-sm text-muted">
          <Spinner size={14} />
          <span>Loading pull requests…</span>
        </div>
      ) : prs.length === 0 ? (
        <div className="flex-1 flex items-center justify-center">
          <EmptyState
            icon={<GitPullRequest size={22} strokeWidth={1.75} />}
            title={`No ${stateFilter === "all" ? "" : `${stateFilter} `}pull requests`}
            description={
              <span className="font-mono text-[11.5px]">{repo ?? cwd}</span>
            }
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex">
          {/* PR List */}
          <div
            ref={listRef}
            tabIndex={0}
            role="listbox"
            aria-label="Pull requests"
            onKeyDown={handleListKeyDown}
            className="w-[260px] shrink-0 border-r border-subtle bg-sidebar/35 overflow-y-auto divide-y divide-subtle/60 outline-none"
          >
            {prs.map((pr) => {
              const active = selectedNum === pr.number;
              const stateMeta = getPrStateMeta(pr);
              const reviewMeta = getReviewMeta(pr.reviewDecision);

              return (
                <button
                  key={pr.number}
                  type="button"
                  role="option"
                  aria-selected={active}
                  data-pr-num={pr.number}
                  onClick={() => setSelectedNum(pr.number)}
                  className={cn(
                    "w-full px-3 py-2.5 text-left transition-colors duration-[90ms] cursor-pointer space-y-1.5",
                    active ? "bg-active" : "hover:bg-hover",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[11px] font-mono text-muted tabular-nums">
                        #{pr.number}
                      </span>
                      <Badge size="xs" variant={stateMeta.variant}>
                        {stateMeta.label}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <ChecksDot state={pr.checksState} />
                      <span className="text-[10.5px] font-mono tabular-nums text-success-text">
                        +{pr.additions}
                      </span>
                      <span className="text-[10.5px] font-mono tabular-nums text-danger-text">
                        -{pr.deletions}
                      </span>
                    </div>
                  </div>

                  <div className="text-[12.5px] font-medium text-primary line-clamp-2 leading-snug">
                    {pr.title}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate font-mono">{pr.author}</span>
                      {reviewMeta && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={cn(
                              "truncate font-medium",
                              reviewMeta.variant === "success"
                                ? "text-success-text"
                                : reviewMeta.variant === "danger"
                                  ? "text-danger-text"
                                  : "text-warning-text",
                            )}
                          >
                            {reviewMeta.label}
                          </span>
                        </>
                      )}
                    </div>
                    <span className="shrink-0 tabular-nums">
                      {formatRelativeTime(pr.updatedAt)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* PR Detail */}
          <div className="flex-1 min-w-0 flex flex-col min-h-0">
            {loadingDetail ? (
              <div className="h-full flex items-center justify-center gap-2 text-ui-sm text-muted">
                <Spinner size={14} />
                <span>Loading PR #{selectedNum}…</span>
              </div>
            ) : detail ? (
              <>
                <div className="px-4 py-3 border-b border-subtle bg-surface/50 shrink-0 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-ui-sm font-mono text-muted tabular-nums">
                          #{detail.number}
                        </span>
                        <Badge size="xs" variant={getPrStateMeta(detail).variant}>
                          {detail.state === "MERGED" && (
                            <GitMerge size={10.5} strokeWidth={1.75} />
                          )}
                          {getPrStateMeta(detail).label}
                        </Badge>
                        {getReviewMeta(detail.reviewDecision) && (
                          <Badge
                            size="xs"
                            variant={getReviewMeta(detail.reviewDecision)!.variant}
                          >
                            {getReviewMeta(detail.reviewDecision)!.label}
                          </Badge>
                        )}
                      </div>
                      <h2 className="text-[14.5px] font-semibold text-primary m-0 leading-snug">
                        {detail.title}
                      </h2>
                      <div className="flex items-center gap-2 text-[11px] font-mono text-muted flex-wrap tabular-nums">
                        <span className="inline-flex items-center gap-1 text-secondary">
                          <GitBranch size={11.5} strokeWidth={1.75} className="text-muted" />
                          <span>{detail.headRefName}</span>
                          <span className="text-muted">→</span>
                          <span>{detail.baseRefName}</span>
                        </span>
                        <span>·</span>
                        <span>{detail.author}</span>
                        <span>·</span>
                        <span>{formatRelativeTime(detail.updatedAt)}</span>
                        <span>·</span>
                        <span>{detail.changedFiles} files</span>
                        <span className="text-success-text">+{detail.additions}</span>
                        <span className="text-danger-text">-{detail.deletions}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <BotActionMenu
                        label="Review with bot"
                        variant="primary"
                        buildPrompt={buildPrReviewPrompt}
                      />
                      {detail.url && isSafeHref(detail.url) && (
                        <a
                          href={detail.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 h-6 px-2 rounded-[6px] bg-elevated hover:bg-hover border border-default text-[11.5px] font-medium text-secondary hover:text-primary transition-colors duration-[90ms]"
                          title="Open on GitHub"
                        >
                          <ExternalLink size={12} strokeWidth={1.75} />
                          <span className="hidden sm:inline">Open on GitHub</span>
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <SegmentedControl<PrDetailTab>
                      aria-label="Pull request details tab"
                      size="sm"
                      value={detailTab}
                      onChange={setDetailTab}
                      options={[
                        { value: "overview", label: "Overview" },
                        {
                          value: "checks",
                          label: `Checks (${detail.checks.length})`,
                        },
                        {
                          value: "diff",
                          label: `Files (${detail.changedFiles})`,
                        },
                      ]}
                    />
                  </div>
                </div>

                {detailTab === "diff" ? (
                  <div className="flex-1 min-h-0">
                    <DiffRenderer diff={detail.diff} emptyMessage="Empty PR diff." />
                  </div>
                ) : detailTab === "checks" ? (
                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {detail.checks.length === 0 ? (
                      <EmptyState
                        compact
                        icon={<CheckCircle2 size={20} strokeWidth={1.75} />}
                        title="No status checks"
                        description="No CI checks were reported for this pull request."
                      />
                    ) : (
                      <>
                        <div className="flex items-center gap-2 flex-wrap">
                          {checkSummary.pass > 0 && (
                            <Badge variant="success" dot>
                              {checkSummary.pass} passed
                            </Badge>
                          )}
                          {checkSummary.fail > 0 && (
                            <Badge variant="danger" dot>
                              {checkSummary.fail} failed
                            </Badge>
                          )}
                          {checkSummary.pending > 0 && (
                            <Badge variant="warning" dot>
                              {checkSummary.pending} pending
                            </Badge>
                          )}
                        </div>

                        <div className="rounded-[8px] border border-subtle bg-surface divide-y divide-subtle overflow-hidden">
                          {detail.checks.map((ch, i) => {
                            const conclusion = ch.conclusion.toUpperCase();
                            const status = ch.status.toUpperCase();
                            const ok =
                              conclusion === "SUCCESS" ||
                              conclusion === "NEUTRAL" ||
                              conclusion === "SKIPPED" ||
                              (status === "COMPLETED" && !conclusion);
                            const fail = [
                              "FAILURE",
                              "ERROR",
                              "TIMED_OUT",
                              "CANCELLED",
                              "ACTION_REQUIRED",
                            ].includes(conclusion);

                            return (
                              <div
                                key={`${ch.name}-${i}`}
                                className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-ui-sm"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {ok ? (
                                    <CheckCircle2
                                      size={14}
                                      strokeWidth={1.75}
                                      className="text-success-text shrink-0"
                                    />
                                  ) : fail ? (
                                    <XCircle
                                      size={14}
                                      strokeWidth={1.75}
                                      className="text-danger-text shrink-0"
                                    />
                                  ) : (
                                    <Clock
                                      size={14}
                                      strokeWidth={1.75}
                                      className="text-warning-text shrink-0"
                                    />
                                  )}
                                  <span className="font-mono text-[12px] text-primary truncate">
                                    {ch.name}
                                  </span>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <Badge
                                    size="xs"
                                    variant={ok ? "success" : fail ? "danger" : "warning"}
                                  >
                                    {ch.conclusion || ch.status || "PENDING"}
                                  </Badge>
                                  {ch.url && isSafeHref(ch.url) && (
                                    <a
                                      href={ch.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-muted hover:text-primary p-1 rounded-[4px] hover:bg-hover transition-colors"
                                      title="View check details"
                                      aria-label={`View ${ch.name} details`}
                                    >
                                      <ExternalLink size={12.5} strokeWidth={1.75} />
                                    </a>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    <div className="p-3.5 rounded-[8px] bg-surface border border-subtle">
                      {detail.body ? (
                        <Markdown text={detail.body} />
                      ) : (
                        <span className="text-ui-sm text-muted italic">
                          No description provided.
                        </span>
                      )}
                    </div>

                    {detail.comments.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-meta text-muted">
                          Comments ({detail.comments.length})
                        </div>
                        {detail.comments.map((cm, i) => (
                          <div
                            key={i}
                            className="p-3.5 rounded-[8px] bg-surface border border-subtle space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-[11.5px] text-muted">
                              <span className="font-mono font-medium text-secondary">
                                {cm.author}
                              </span>
                              <span className="tabular-nums">
                                {formatRelativeTime(cm.createdAt)}
                              </span>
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
              <div className="h-full flex items-center justify-center">
                <EmptyState
                  compact
                  icon={<GitPullRequest size={20} strokeWidth={1.75} />}
                  title="Select a pull request"
                  description="Choose a PR from the list to inspect overview, checks, and diff."
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
