import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronsUpDown, Columns2, FileDiff, Rows2 } from "lucide-react";
import { api } from "../api";
import { EmptyState, SegmentedControl, Spinner, cn } from "./ui";

export type DiffViewMode = "unified" | "split";

export interface DiffRendererProps {
  diff: string;
  emptyMessage?: string;
  /** Workspace + relative path to enable expanding omitted lines between hunks */
  cwd?: string;
  filePath?: string;
  /** Optional controlled view mode */
  viewMode?: DiffViewMode;
  onViewModeChange?: (mode: DiffViewMode) => void;
}

interface DiffLine {
  kind: "ctx" | "add" | "del";
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

interface DiffHunk {
  id: string;
  header: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffLine[];
}

interface DiffFileSection {
  id: string;
  filePath: string;
  metaLines: string[];
  hunks: DiffHunk[];
  additions: number;
  deletions: number;
}

interface InlineSegment {
  text: string;
  changed: boolean;
}

function tokenizeLine(line: string): string[] {
  return line.match(/\s+|[A-Za-z0-9_$]+|./g) ?? [];
}

/**
 * Token-level LCS diff between a changed line pair.
 * Falls back cleanly to whole-line highlight when lines are huge or completely unrelated.
 */
function diffLineTokens(
  oldText: string,
  newText: string,
): { oldSegs: InlineSegment[]; newSegs: InlineSegment[] } | null {
  if (oldText === newText) return null;
  const a = tokenizeLine(oldText);
  const b = tokenizeLine(newText);
  if (a.length === 0 || b.length === 0) return null;
  if (a.length * b.length > 24_000) return null;

  const m = a.length;
  const n = b.length;
  const dp = new Uint16Array((m + 1) * (n + 1));
  const stride = n + 1;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i * stride + j] = dp[(i - 1) * stride + (j - 1)] + 1;
      } else {
        const up = dp[(i - 1) * stride + j];
        const left = dp[i * stride + (j - 1)];
        dp[i * stride + j] = up >= left ? up : left;
      }
    }
  }

  const commonTokens = dp[m * stride + n];
  // Skip word-diff highlight if lines share almost nothing (avoid noisy confetti)
  if (commonTokens === 0 || (commonTokens < Math.min(m, n) * 0.25 && commonTokens < 3)) {
    return null;
  }

  const aKeep = new Uint8Array(m);
  const bKeep = new Uint8Array(n);
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) {
      aKeep[i - 1] = 1;
      bKeep[j - 1] = 1;
      i--;
      j--;
    } else if (dp[(i - 1) * stride + j] >= dp[i * stride + (j - 1)]) {
      i--;
    } else {
      j--;
    }
  }

  const merge = (tokens: string[], keep: Uint8Array): InlineSegment[] => {
    const segs: InlineSegment[] = [];
    for (let k = 0; k < tokens.length; k++) {
      const changed = keep[k] === 0;
      const last = segs[segs.length - 1];
      if (last && last.changed === changed) {
        last.text += tokens[k];
      } else {
        segs.push({ text: tokens[k], changed });
      }
    }
    return segs;
  };

  return { oldSegs: merge(a, aKeep), newSegs: merge(b, bKeep) };
}

function parseUnifiedDiffSections(diff: string, fallbackPath?: string): DiffFileSection[] {
  const rawLines = diff.split("\n");
  const sections: DiffFileSection[] = [];
  let current: DiffFileSection | null = null;
  let currentHunk: DiffHunk | null = null;
  let oldNum = 0;
  let newNum = 0;

  const ensureSection = (path = fallbackPath || "diff") => {
    if (!current) {
      current = {
        id: `sec-${sections.length}`,
        filePath: path,
        metaLines: [],
        hunks: [],
        additions: 0,
        deletions: 0,
      };
      sections.push(current);
    }
    return current;
  };

  for (const line of rawLines) {
    if (line.startsWith("diff --git ")) {
      const m = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
      const filePath = m?.[2] ?? fallbackPath ?? line;
      current = {
        id: `sec-${sections.length}`,
        filePath,
        metaLines: [],
        hunks: [],
        additions: 0,
        deletions: 0,
      };
      sections.push(current);
      currentHunk = null;
      continue;
    }

    if (
      line.startsWith("index ") ||
      line.startsWith("--- ") ||
      line.startsWith("+++ ") ||
      line.startsWith("new file mode") ||
      line.startsWith("deleted file mode") ||
      line.startsWith("similarity index") ||
      line.startsWith("rename from ") ||
      line.startsWith("rename to ") ||
      line.startsWith("Binary files ") ||
      line.startsWith("Binary untracked file:")
    ) {
      const sec = ensureSection();
      if (
        !line.startsWith("index ") &&
        !line.startsWith("--- ") &&
        !line.startsWith("+++ ")
      ) {
        sec.metaLines.push(line);
      }
      continue;
    }

    if (line.startsWith("@@")) {
      const sec = ensureSection();
      const m = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      oldNum = m ? Number.parseInt(m[1], 10) : 1;
      const oldCount = m && m[2] !== undefined ? Number.parseInt(m[2], 10) : 1;
      newNum = m ? Number.parseInt(m[3], 10) : 1;
      const newCount = m && m[4] !== undefined ? Number.parseInt(m[4], 10) : 1;
      currentHunk = {
        id: `${sec.id}-h-${sec.hunks.length}`,
        header: line,
        oldStart: oldNum,
        oldCount,
        newStart: newNum,
        newCount,
        lines: [],
      };
      sec.hunks.push(currentHunk);
      continue;
    }

    if (line === "\\ No newline at end of file") {
      continue;
    }

    if (currentHunk) {
      const sec = ensureSection();
      if (line.startsWith("+")) {
        sec.additions += 1;
        currentHunk.lines.push({
          kind: "add",
          oldLine: null,
          newLine: newNum++,
          text: line.slice(1),
        });
      } else if (line.startsWith("-")) {
        sec.deletions += 1;
        currentHunk.lines.push({
          kind: "del",
          oldLine: oldNum++,
          newLine: null,
          text: line.slice(1),
        });
      } else if (line.startsWith(" ")) {
        currentHunk.lines.push({
          kind: "ctx",
          oldLine: oldNum++,
          newLine: newNum++,
          text: line.slice(1),
        });
      }
    } else if (line.trim().length > 0) {
      const sec = ensureSection();
      sec.metaLines.push(line);
    }
  }

  return sections;
}

function isLineKind(entry: HunkEntry, kind: DiffLine["kind"]): boolean {
  return entry.type === "line" && entry.line.kind === kind;
}

type HunkEntry =
  | {
      type: "line";
      line: DiffLine;
      segments?: InlineSegment[] | null;
    }
  | {
      type: "collapsed";
      id: string;
      lines: DiffLine[];
    };

const CONTEXT_KEEP = 3;
const MIN_COLLAPSE_RUN = 9;

function buildHunkDisplayEntries(
  hunk: DiffHunk,
  expandedIds: Set<string>,
): {
  entries: HunkEntry[];
  splitRows: Array<
    | {
        type: "pair";
        left: DiffLine | null;
        leftSegs?: InlineSegment[] | null;
        right: DiffLine | null;
        rightSegs?: InlineSegment[] | null;
      }
    | {
        type: "collapsed";
        id: string;
        lines: DiffLine[];
      }
  >;
} {
  const lines = hunk.lines;
  const wordSegs = new Map<number, InlineSegment[]>();

  // Pair contiguous del/add runs for word-level diffing
  let idx = 0;
  while (idx < lines.length) {
    if (lines[idx].kind === "del") {
      const delStart = idx;
      while (idx < lines.length && lines[idx].kind === "del") idx++;
      const addStart = idx;
      while (idx < lines.length && lines[idx].kind === "add") idx++;
      const delCount = addStart - delStart;
      const addCount = idx - addStart;
      const pairs = Math.min(delCount, addCount);
      for (let p = 0; p < pairs; p++) {
        const res = diffLineTokens(lines[delStart + p].text, lines[addStart + p].text);
        if (res) {
          wordSegs.set(delStart + p, res.oldSegs);
          wordSegs.set(addStart + p, res.newSegs);
        }
      }
    } else {
      idx++;
    }
  }

  // Collapse long contiguous ctx runs inside a hunk
  const entries: HunkEntry[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].kind === "ctx") {
      const runStart = i;
      while (i < lines.length && lines[i].kind === "ctx") i++;
      const runLen = i - runStart;
      const collapseId = `${hunk.id}-ctx-${runStart}`;
      if (runLen >= MIN_COLLAPSE_RUN && !expandedIds.has(collapseId)) {
        for (let k = runStart; k < runStart + CONTEXT_KEEP; k++) {
          entries.push({ type: "line", line: lines[k] });
        }
        entries.push({
          type: "collapsed",
          id: collapseId,
          lines: lines.slice(runStart + CONTEXT_KEEP, i - CONTEXT_KEEP),
        });
        for (let k = i - CONTEXT_KEEP; k < i; k++) {
          entries.push({ type: "line", line: lines[k] });
        }
      } else {
        for (let k = runStart; k < i; k++) {
          entries.push({ type: "line", line: lines[k] });
        }
      }
    } else {
      entries.push({
        type: "line",
        line: lines[i],
        segments: wordSegs.get(i) ?? null,
      });
      i++;
    }
  }

  // Build split rows from entries
  const splitRows: Array<
    | {
        type: "pair";
        left: DiffLine | null;
        leftSegs?: InlineSegment[] | null;
        right: DiffLine | null;
        rightSegs?: InlineSegment[] | null;
      }
    | {
        type: "collapsed";
        id: string;
        lines: DiffLine[];
      }
  > = [];

  let e = 0;
  while (e < entries.length) {
    const cur = entries[e];
    if (cur.type === "collapsed") {
      splitRows.push(cur);
      e++;
      continue;
    }
    if (cur.line.kind === "ctx") {
      splitRows.push({ type: "pair", left: cur.line, right: cur.line });
      e++;
      continue;
    }
    const dels: Array<{ line: DiffLine; segs?: InlineSegment[] | null }> = [];
    const adds: Array<{ line: DiffLine; segs?: InlineSegment[] | null }> = [];
    while (e < entries.length && isLineKind(entries[e], "del")) {
      const item = entries[e] as Extract<HunkEntry, { type: "line" }>;
      dels.push({ line: item.line, segs: item.segments });
      e++;
    }
    while (e < entries.length && isLineKind(entries[e], "add")) {
      const item = entries[e] as Extract<HunkEntry, { type: "line" }>;
      adds.push({ line: item.line, segs: item.segments });
      e++;
    }
    const count = Math.max(dels.length, adds.length);
    for (let k = 0; k < count; k++) {
      splitRows.push({
        type: "pair",
        left: dels[k]?.line ?? null,
        leftSegs: dels[k]?.segs ?? null,
        right: adds[k]?.line ?? null,
        rightSegs: adds[k]?.segs ?? null,
      });
    }
  }

  return { entries, splitRows };
}

function renderSegments(
  text: string,
  segments: InlineSegment[] | null | undefined,
  highlightCls: string,
) {
  if (!segments) return text || " ";
  return segments.map((seg, idx) =>
    seg.changed ? (
      <span key={idx} className={highlightCls}>
        {seg.text}
      </span>
    ) : (
      <Fragment key={idx}>{seg.text}</Fragment>
    ),
  );
}

export function DiffRenderer({
  diff,
  emptyMessage = "No diff to display.",
  cwd,
  filePath,
  viewMode: controlledMode,
  onViewModeChange,
}: DiffRendererProps) {
  const [internalMode, setInternalMode] = useState<DiffViewMode>("unified");
  const mode = controlledMode ?? internalMode;
  const setMode = (next: DiffViewMode) => {
    if (controlledMode === undefined) setInternalMode(next);
    onViewModeChange?.(next);
  };

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [expandedGaps, setExpandedGaps] = useState<Set<string>>(() => new Set());
  const [fileLinesCache, setFileLinesCache] = useState<string[] | null>(null);
  const [loadingGapId, setLoadingGapId] = useState<string | null>(null);

  useEffect(() => {
    setExpandedIds(new Set());
    setExpandedGaps(new Set());
    setFileLinesCache(null);
    setLoadingGapId(null);
  }, [diff, cwd, filePath]);

  const sections = useMemo(
    () => (diff.trim() ? parseUnifiedDiffSections(diff, filePath) : []),
    [diff, filePath],
  );

  const totals = useMemo(() => {
    let additions = 0;
    let deletions = 0;
    let hunks = 0;
    for (const s of sections) {
      additions += s.additions;
      deletions += s.deletions;
      hunks += s.hunks.length;
    }
    return { additions, deletions, hunks };
  }, [sections]);

  const expandInlineRun = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  const expandBetweenHunkGap = async (gapId: string, secFilePath: string) => {
    if (!cwd || !secFilePath) return;
    if (!fileLinesCache) {
      setLoadingGapId(gapId);
      try {
        const res = await api.readFile(cwd, secFilePath);
        if (!res.binary) {
          setFileLinesCache(res.content.split("\n"));
          setExpandedGaps((prev) => new Set(prev).add(gapId));
        }
      } catch {
        // Ignore if file can't be read (e.g. deleted file)
      } finally {
        setLoadingGapId(null);
      }
      return;
    }
    setExpandedGaps((prev) => new Set(prev).add(gapId));
  };

  const renderGapDivider = (
    gapId: string,
    secFilePath: string,
    startNewLine: number,
    endNewLine: number,
    startOldLine: number,
    canExpandFromDisk: boolean,
  ) => {
    const count = endNewLine - startNewLine + 1;
    if (count <= 0) return null;

    if (expandedGaps.has(gapId) && fileLinesCache) {
      const slice = fileLinesCache.slice(startNewLine - 1, endNewLine);
      if (mode === "split") {
        return slice.map((text, idx) => {
          const oldNo = startOldLine + idx;
          const newNo = startNewLine + idx;
          return (
            <div key={`${gapId}-${idx}`} className="grid grid-cols-2 border-b border-subtle/20 text-secondary">
              <div className="flex items-stretch border-r border-subtle/50 min-w-0">
                <span className="w-11 shrink-0 text-right pr-2 select-none text-[11px] tabular-nums text-muted/60 border-r border-subtle/40">
                  {oldNo}
                </span>
                <span className="px-3 whitespace-pre overflow-hidden text-ellipsis select-text">
                  {text || " "}
                </span>
              </div>
              <div className="flex items-stretch min-w-0">
                <span className="w-11 shrink-0 text-right pr-2 select-none text-[11px] tabular-nums text-muted/60 border-r border-subtle/40">
                  {newNo}
                </span>
                <span className="px-3 whitespace-pre overflow-hidden text-ellipsis select-text">
                  {text || " "}
                </span>
              </div>
            </div>
          );
        });
      }

      return slice.map((text, idx) => (
        <div key={`${gapId}-${idx}`} className="flex items-stretch text-secondary hover:bg-hover/30">
          <span className="w-11 shrink-0 text-right pr-2 select-none text-[11px] tabular-nums text-muted/60 border-r border-subtle/40">
            {startOldLine + idx}
          </span>
          <span className="w-11 shrink-0 text-right pr-2 select-none text-[11px] tabular-nums text-muted/60 border-r border-subtle/40">
            {startNewLine + idx}
          </span>
          <span className="w-5 shrink-0 text-center select-none text-muted/40"> </span>
          <span className="pr-4 whitespace-pre select-text">{text || " "}</span>
        </div>
      ));
    }

    if (!canExpandFromDisk) {
      return (
        <div className="px-3 py-1 bg-elevated/40 border-y border-subtle/60 text-[11px] font-sans text-muted flex items-center gap-2 select-none">
          <ChevronsUpDown size={12} strokeWidth={1.75} className="shrink-0 opacity-70" />
          <span>{count} unchanged {count === 1 ? "line" : "lines"}</span>
        </div>
      );
    }

    const isLoading = loadingGapId === gapId;
    return (
      <button
        type="button"
        onClick={() => void expandBetweenHunkGap(gapId, secFilePath)}
        disabled={isLoading}
        className="w-full px-3 py-1 bg-elevated/55 hover:bg-hover border-y border-subtle/70 text-[11px] font-sans text-secondary hover:text-primary flex items-center gap-2 transition-colors duration-[90ms] cursor-pointer text-left"
      >
        {isLoading ? (
          <Spinner size={12} />
        ) : (
          <ChevronsUpDown size={12} strokeWidth={1.75} className="shrink-0 text-muted" />
        )}
        <span>
          Show {count} unchanged {count === 1 ? "line" : "lines"}
        </span>
      </button>
    );
  };

  if (sections.length === 0) {
    return (
      <div className="h-full flex items-center justify-center bg-code-bg">
        <EmptyState
          compact
          icon={<FileDiff size={20} strokeWidth={1.75} />}
          title={emptyMessage}
        />
      </div>
    );
  }

  const showFileStickies = sections.length > 1;
  const canExpandDisk = Boolean(cwd && filePath && sections.length === 1);

  return (
    <div className="h-full flex flex-col min-h-0 bg-code-bg">
      {/* Compact diff sub-header */}
      <div className="h-8 px-3 border-b border-subtle bg-sidebar/35 flex items-center justify-between gap-2 shrink-0 select-none">
        <div className="flex items-center gap-2 min-w-0 text-[11.5px]">
          <span className="font-mono text-secondary truncate">
            {sections.length === 1 ? sections[0].filePath : `${sections.length} files changed`}
          </span>
          {totals.hunks > 0 && (
            <span className="text-[11px] text-muted tabular-nums shrink-0">
              {totals.hunks} {totals.hunks === 1 ? "hunk" : "hunks"}
            </span>
          )}
          {(totals.additions > 0 || totals.deletions > 0) && (
            <span className="font-mono text-[11px] tabular-nums inline-flex items-center gap-1.5 shrink-0">
              <span className="text-success-text">+{totals.additions}</span>
              <span className="text-danger-text">-{totals.deletions}</span>
            </span>
          )}
        </div>

        <SegmentedControl<DiffViewMode>
          aria-label="Diff view mode"
          size="sm"
          value={mode}
          onChange={setMode}
          options={[
            {
              value: "unified",
              label: "Unified",
              icon: <Rows2 size={12} strokeWidth={1.75} />,
            },
            {
              value: "split",
              label: "Split",
              icon: <Columns2 size={12} strokeWidth={1.75} />,
            },
          ]}
        />
      </div>

      {/* Scrollable diff canvas */}
      <div className="flex-1 min-h-0 overflow-auto font-mono text-[12px] leading-[1.58]">
        <div className={mode === "split" ? "min-w-[680px]" : "min-w-max"}>
          {sections.map((sec) => (
            <div key={sec.id} className="mb-2 last:mb-0">
              {showFileStickies && (
                <div className="sticky top-0 z-20 h-7 px-3 flex items-center justify-between gap-2 bg-sidebar/95 backdrop-blur-xs border-y border-default text-[11.5px]">
                  <span className="font-mono font-medium text-primary truncate">{sec.filePath}</span>
                  <span className="font-mono text-[11px] tabular-nums inline-flex items-center gap-1.5 shrink-0">
                    {sec.additions > 0 && <span className="text-success-text">+{sec.additions}</span>}
                    {sec.deletions > 0 && <span className="text-danger-text">-{sec.deletions}</span>}
                  </span>
                </div>
              )}

              {sec.metaLines.length > 0 && (
                <div className="px-3 py-1.5 text-[11px] text-muted border-b border-subtle bg-surface/50">
                  {sec.metaLines.map((m, i) => (
                    <div key={i}>{m}</div>
                  ))}
                </div>
              )}

              {sec.hunks.map((hunk, hunkIdx) => {
                const { entries, splitRows } = buildHunkDisplayEntries(hunk, expandedIds);

                const prevHunk = hunkIdx > 0 ? sec.hunks[hunkIdx - 1] : null;
                const gapBlock =
                  prevHunk && prevHunk.newCount > 0 && hunk.newStart > prevHunk.newStart + prevHunk.newCount
                    ? renderGapDivider(
                        `${sec.id}-gap-${hunkIdx}`,
                        sec.filePath,
                        prevHunk.newStart + prevHunk.newCount,
                        hunk.newStart - 1,
                        prevHunk.oldStart + prevHunk.oldCount,
                        canExpandDisk,
                      )
                    : null;

                return (
                  <div key={hunk.id}>
                    {gapBlock}

                    {/* Sticky hunk header */}
                    <div
                      className={cn(
                        "sticky z-10 px-3 py-1 text-[11px] bg-elevated/95 backdrop-blur-xs border-y border-subtle text-secondary select-text",
                        showFileStickies ? "top-7" : "top-0",
                      )}
                    >
                      <span className="text-brand-fg">{hunk.header.match(/^@@[^@]+@@/)?.[0] ?? hunk.header}</span>
                      <span className="text-muted ml-2">
                        {hunk.header.replace(/^@@[^@]+@@\s*/, "")}
                      </span>
                    </div>

                    {mode === "unified" ? (
                      <div>
                        {entries.map((entry, rowIdx) => {
                          if (entry.type === "collapsed") {
                            return (
                              <button
                                key={entry.id}
                                type="button"
                                onClick={() => expandInlineRun(entry.id)}
                                className="w-full px-3 py-1 bg-elevated/55 hover:bg-hover border-y border-subtle/70 text-[11px] font-sans text-secondary hover:text-primary flex items-center gap-2 transition-colors duration-[90ms] cursor-pointer text-left"
                              >
                                <ChevronsUpDown size={12} strokeWidth={1.75} className="text-muted shrink-0" />
                                <span>
                                  Show {entry.lines.length} unchanged{" "}
                                  {entry.lines.length === 1 ? "line" : "lines"}
                                </span>
                              </button>
                            );
                          }

                          const row = entry.line;
                          const rowBg =
                            row.kind === "add"
                              ? "bg-success-soft text-primary"
                              : row.kind === "del"
                                ? "bg-danger-soft text-primary"
                                : "text-secondary hover:bg-hover/30";
                          const marker = row.kind === "add" ? "+" : row.kind === "del" ? "-" : " ";
                          const markerCls =
                            row.kind === "add"
                              ? "text-success-text"
                              : row.kind === "del"
                                ? "text-danger-text"
                                : "text-muted/40";
                          const segCls =
                            row.kind === "add"
                              ? "bg-success/28 text-primary rounded-[2px]"
                              : "bg-danger/28 text-primary rounded-[2px]";

                          return (
                            <div key={`${hunk.id}-${rowIdx}`} className={cn("flex items-stretch", rowBg)}>
                              <span className="w-11 shrink-0 text-right pr-2 select-none text-[11px] tabular-nums text-muted/60 border-r border-subtle/40">
                                {row.oldLine ?? ""}
                              </span>
                              <span className="w-11 shrink-0 text-right pr-2 select-none text-[11px] tabular-nums text-muted/60 border-r border-subtle/40">
                                {row.newLine ?? ""}
                              </span>
                              <span className={cn("w-5 shrink-0 text-center select-none font-semibold", markerCls)}>
                                {marker}
                              </span>
                              <span className="pr-4 whitespace-pre select-text">
                                {renderSegments(row.text, entry.segments, segCls)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div>
                        {splitRows.map((row, rowIdx) => {
                          if (row.type === "collapsed") {
                            return (
                              <button
                                key={row.id}
                                type="button"
                                onClick={() => expandInlineRun(row.id)}
                                className="w-full px-3 py-1 bg-elevated/55 hover:bg-hover border-y border-subtle/70 text-[11px] font-sans text-secondary hover:text-primary flex items-center gap-2 transition-colors duration-[90ms] cursor-pointer text-left"
                              >
                                <ChevronsUpDown size={12} strokeWidth={1.75} className="text-muted shrink-0" />
                                <span>
                                  Show {row.lines.length} unchanged{" "}
                                  {row.lines.length === 1 ? "line" : "lines"}
                                </span>
                              </button>
                            );
                          }

                          const { left, leftSegs, right, rightSegs } = row;
                          const leftEmpty = left === null;
                          const rightEmpty = right === null;

                          return (
                            <div
                              key={`${hunk.id}-sp-${rowIdx}`}
                              className="grid grid-cols-2 border-b border-subtle/15"
                            >
                              {/* Left (Old) */}
                              <div
                                className={cn(
                                  "flex items-stretch min-w-0 border-r border-subtle/50",
                                  leftEmpty
                                    ? "bg-sidebar/30"
                                    : left.kind === "del"
                                      ? "bg-danger-soft text-primary"
                                      : "text-secondary",
                                )}
                              >
                                <span className="w-11 shrink-0 text-right pr-2 select-none text-[11px] tabular-nums text-muted/60 border-r border-subtle/40">
                                  {left?.oldLine ?? ""}
                                </span>
                                <span
                                  className={cn(
                                    "w-4 shrink-0 text-center select-none font-semibold",
                                    left?.kind === "del" ? "text-danger-text" : "text-muted/35",
                                  )}
                                >
                                  {left?.kind === "del" ? "-" : ""}
                                </span>
                                <span className="pr-3 whitespace-pre overflow-x-auto select-text flex-1 min-w-0">
                                  {left
                                    ? renderSegments(
                                        left.text,
                                        leftSegs,
                                        "bg-danger/28 text-primary rounded-[2px]",
                                      )
                                    : ""}
                                </span>
                              </div>

                              {/* Right (New) */}
                              <div
                                className={cn(
                                  "flex items-stretch min-w-0",
                                  rightEmpty
                                    ? "bg-sidebar/30"
                                    : right.kind === "add"
                                      ? "bg-success-soft text-primary"
                                      : "text-secondary",
                                )}
                              >
                                <span className="w-11 shrink-0 text-right pr-2 select-none text-[11px] tabular-nums text-muted/60 border-r border-subtle/40">
                                  {right?.newLine ?? ""}
                                </span>
                                <span
                                  className={cn(
                                    "w-4 shrink-0 text-center select-none font-semibold",
                                    right?.kind === "add" ? "text-success-text" : "text-muted/35",
                                  )}
                                >
                                  {right?.kind === "add" ? "+" : ""}
                                </span>
                                <span className="pr-3 whitespace-pre overflow-x-auto select-text flex-1 min-w-0">
                                  {right
                                    ? renderSegments(
                                        right.text,
                                        rightSegs,
                                        "bg-success/28 text-primary rounded-[2px]",
                                      )
                                    : ""}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
