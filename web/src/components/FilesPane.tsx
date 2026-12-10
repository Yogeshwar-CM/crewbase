import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import type { FileContent, FileEntry } from "../types";
import { ChevronRightIcon, CopyIcon, FileIcon, FolderIcon, RefreshIcon } from "./Icons";

interface FilesPaneProps {
  cwd: string;
  onCwdChange?: (cwd: string) => void;
  onSendPrompt?: (prompt: string) => void;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function FilesPane({ cwd, onSendPrompt }: FilesPaneProps) {
  const [treeMap, setTreeMap] = useState<Record<string, FileEntry[]>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState("");
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<FileContent | null>(null);
  const [loadingTree, setLoadingTree] = useState(false);
  const [loadingFile, setLoadingFile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadDir = useCallback(
    async (relDir: string) => {
      if (!cwd) return;
      const res = await api.listFiles(cwd, relDir);
      setTreeMap((prev) => ({ ...prev, [relDir]: res.entries }));
    },
    [cwd],
  );

  const reloadRoot = useCallback(async () => {
    if (!cwd) return;
    setLoadingTree(true);
    setError(null);
    setTreeMap({});
    setExpanded({});
    setSelectedPath(null);
    setFileContent(null);
    try {
      const res = await api.listFiles(cwd, "");
      setTreeMap({ "": res.entries });
      // Auto-select README.md or package.json if present for immediate context
      const preferred =
        res.entries.find((e) => e.kind === "file" && /^readme\.md$/i.test(e.name)) ??
        res.entries.find((e) => e.kind === "file" && e.name === "package.json") ??
        res.entries.find((e) => e.kind === "file");
      if (preferred) setSelectedPath(preferred.path);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to list files");
    } finally {
      setLoadingTree(false);
    }
  }, [cwd]);

  useEffect(() => {
    void reloadRoot();
  }, [reloadRoot]);

  useEffect(() => {
    if (!cwd || !selectedPath) {
      setFileContent(null);
      return;
    }
    let cancelled = false;
    setLoadingFile(true);
    api
      .readFile(cwd, selectedPath)
      .then((res) => {
        if (!cancelled) setFileContent(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setFileContent({
            path: selectedPath,
            name: selectedPath.split("/").pop() ?? selectedPath,
            size: 0,
            binary: false,
            truncated: false,
            language: "text",
            content: `Error reading file: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingFile(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cwd, selectedPath]);

  const toggleFolder = async (dirPath: string) => {
    const nextOpen = !expanded[dirPath];
    setExpanded((prev) => ({ ...prev, [dirPath]: nextOpen }));
    if (nextOpen && !treeMap[dirPath]) {
      try {
        await loadDir(dirPath);
      } catch {
        // ignore
      }
    }
  };

  const lines = useMemo(() => (fileContent && !fileContent.binary ? fileContent.content.split("\n") : []), [fileContent]);

  const handleCopyPath = () => {
    if (!selectedPath) return;
    void navigator.clipboard?.writeText(selectedPath);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const renderEntries = (dirPath: string, depth: number): React.ReactNode => {
    const entries = treeMap[dirPath] ?? [];
    const q = filter.trim().toLowerCase();
    const visible = q
      ? entries.filter((e) => e.kind === "dir" || e.name.toLowerCase().includes(q) || e.path.toLowerCase().includes(q))
      : entries;

    return visible.map((entry) => {
      const isDir = entry.kind === "dir";
      const isOpen = Boolean(expanded[entry.path]);
      const isActive = selectedPath === entry.path;

      return (
        <div key={entry.path}>
          <button
            type="button"
            onClick={() => (isDir ? void toggleFolder(entry.path) : setSelectedPath(entry.path))}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            className={`w-full pr-2.5 py-1 flex items-center gap-1.5 text-left text-[12px] transition-colors ${
              isActive
                ? "bg-active text-fg font-medium"
                : "text-fg-secondary hover:bg-hover hover:text-fg"
            }`}
          >
            {isDir ? (
              <>
                <ChevronRightIcon
                  className={`w-3 h-3 text-fg-muted shrink-0 transition-transform ${isOpen ? "rotate-90" : ""}`}
                />
                <FolderIcon className="w-3.5 h-3.5 text-fg-muted shrink-0" />
              </>
            ) : (
              <>
                <span className="w-3 shrink-0" />
                <FileIcon className="w-3.5 h-3.5 text-fg-muted/80 shrink-0" />
              </>
            )}
            <span className="truncate font-mono text-[11.5px]">{entry.name}</span>
          </button>
          {isDir && isOpen && renderEntries(entry.path, depth + 1)}
        </div>
      );
    });
  };

  if (!cwd) {
    return <div className="h-full flex items-center justify-center text-xs text-fg-muted">Select a workspace to browse files.</div>;
  }

  return (
    <div className="h-full flex min-h-0 bg-app">
      {/* File Tree */}
      <div className="w-[220px] shrink-0 border-r border-border-subtle bg-sidebar/40 flex flex-col min-h-0">
        <div className="p-2 border-b border-border-subtle flex items-center gap-1.5">
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter files…"
            className="flex-1 min-w-0 px-2 py-1 rounded-md bg-app border border-border-subtle text-[11.5px] text-fg placeholder:text-fg-muted focus:outline-none focus:border-border-strong"
          />
          <button
            type="button"
            onClick={() => void reloadRoot()}
            disabled={loadingTree}
            title="Refresh files"
            className="p-1 rounded text-fg-muted hover:text-fg hover:bg-hover transition-colors"
          >
            <RefreshIcon className={`w-3.5 h-3.5 ${loadingTree ? "animate-spin" : ""}`} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-1">
          {error ? (
            <div className="p-3 text-xs text-danger-text">{error}</div>
          ) : loadingTree ? (
            <div className="p-3 text-xs text-fg-muted">Loading…</div>
          ) : (
            renderEntries("", 0)
          )}
        </div>
      </div>

      {/* File Viewer */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        {selectedPath && fileContent ? (
          <>
            <div className="px-3 py-1.5 border-b border-border-subtle bg-sidebar/60 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[12px] font-mono text-fg truncate">{fileContent.path}</span>
                <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded bg-elevated border border-border-subtle text-fg-muted">
                  {fileContent.language}
                </span>
                <span className="text-[10.5px] font-mono text-fg-muted">
                  {formatBytes(fileContent.size)}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyPath}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-elevated hover:bg-hover border border-border-subtle text-fg-secondary hover:text-fg transition-colors"
                >
                  <CopyIcon className="w-3 h-3" />
                  <span>{copied ? "Copied" : "Path"}</span>
                </button>
                {onSendPrompt && (
                  <button
                    type="button"
                    onClick={() =>
                      onSendPrompt(`Inspect \`${fileContent.path}\` in \`${cwd}\` and explain or improve it.`)
                    }
                    className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-elevated hover:bg-hover border border-border-subtle text-fg-secondary hover:text-fg transition-colors"
                  >
                    Ask bot
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-auto bg-code-bg font-mono text-[12px] leading-[1.6]">
              {loadingFile ? (
                <div className="p-6 text-xs text-fg-muted">Loading file…</div>
              ) : fileContent.binary ? (
                <div className="p-6 text-xs text-fg-muted">
                  Binary file ({formatBytes(fileContent.size)}) — preview disabled.
                </div>
              ) : (
                <div className="min-w-max py-2">
                  {fileContent.truncated && (
                    <div className="mx-3 mb-2 px-2.5 py-1 rounded bg-warning-soft border border-warning-border text-[11px] text-warning-text">
                      Showing first 512 KB of {formatBytes(fileContent.size)}.
                    </div>
                  )}
                  {lines.map((line, i) => (
                    <div key={i} className="flex hover:bg-hover/35">
                      <span className="w-12 shrink-0 text-right pr-3 select-none text-[11px] text-fg-muted/50 border-r border-border-subtle/40">
                        {i + 1}
                      </span>
                      <span className="pl-3 pr-4 whitespace-pre text-fg-secondary select-text">
                        {line || " "}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="h-full flex items-center justify-center text-xs text-fg-muted">
            Select a file to view its contents.
          </div>
        )}
      </div>
    </div>
  );
}
