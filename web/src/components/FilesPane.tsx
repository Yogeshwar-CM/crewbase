import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  Check,
  ChevronRight,
  Copy,
  File,
  FileCode2,
  FileImage,
  FileJson2,
  FileText,
  Folder,
  FolderOpen,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { api } from "../api";
import type { FileContent, FileEntry } from "../types";
import { BotActionMenu } from "./tools/BotActionMenu";
import { fuzzyMatch } from "./tools/fuzzy";
import { TOKEN_CLASSES, highlightLines } from "./tools/syntaxHighlight";
import { ToolToolbar } from "./tools/ToolToolbar";
import { EmptyState, IconButton, Input, SegmentedControl, Spinner, cn } from "./ui";

interface FilesPaneProps {
  cwd: string;
  onCwdChange?: (cwd: string) => void;
  onSendPrompt?: (prompt: string) => void;
  /** A file to open (and reveal in the tree) when the pane loads, e.g. from search. */
  focusPath?: string;
  /** Called once focusPath has been opened, so it isn't reopened on every refresh. */
  onFocusConsumed?: () => void;
}

const CODE_EXTS = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "rs", "go", "sh", "zsh",
  "bash", "css", "scss", "html", "sql", "c", "cpp", "h", "hpp", "java",
  "rb", "php", "swift", "kt", "vue", "svelte",
]);
const JSON_EXTS = new Set(["json", "jsonc", "yaml", "yml", "toml", "lock", "env"]);
const MD_EXTS = new Set(["md", "mdx", "txt", "rst", "csv", "log"]);
const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "ico", "bmp", "avif"]);

function getExtension(name: string): string {
  const lower = name.toLowerCase();
  if (lower === ".env" || lower.startsWith(".env.")) return "env";
  const dot = lower.lastIndexOf(".");
  return dot >= 0 ? lower.slice(dot + 1) : "";
}

function FileTypeIcon({ name, className }: { name: string; className?: string }) {
  const ext = getExtension(name);
  if (IMAGE_EXTS.has(ext)) {
    return <FileImage size={14} strokeWidth={1.75} className={cn("text-muted shrink-0", className)} />;
  }
  if (JSON_EXTS.has(ext)) {
    return <FileJson2 size={14} strokeWidth={1.75} className={cn("text-muted shrink-0", className)} />;
  }
  if (MD_EXTS.has(ext)) {
    return <FileText size={14} strokeWidth={1.75} className={cn("text-muted shrink-0", className)} />;
  }
  if (CODE_EXTS.has(ext)) {
    return <FileCode2 size={14} strokeWidth={1.75} className={cn("text-muted shrink-0", className)} />;
  }
  return <File size={14} strokeWidth={1.75} className={cn("text-muted shrink-0", className)} />;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function FilesPane({ cwd, onCwdChange, focusPath, onFocusConsumed }: FilesPaneProps) {
  const focusPathRef = useRef(focusPath);
  focusPathRef.current = focusPath;
  const onFocusConsumedRef = useRef(onFocusConsumed);
  onFocusConsumedRef.current = onFocusConsumed;
  const [treeMap, setTreeMap] = useState<Record<string, FileEntry[]>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loadingDirs, setLoadingDirs] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState("");
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<FileContent | null>(null);
  const [loadingTree, setLoadingTree] = useState(false);
  const [loadingFile, setLoadingFile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [svgMode, setSvgMode] = useState<"code" | "preview">("code");

  const treeContainerRef = useRef<HTMLDivElement>(null);

  const loadDir = useCallback(
    async (relDir: string) => {
      if (!cwd) return;
      setLoadingDirs((prev) => ({ ...prev, [relDir]: true }));
      try {
        const res = await api.listFiles(cwd, relDir);
        setTreeMap((prev) => ({ ...prev, [relDir]: res.entries }));
      } finally {
        setLoadingDirs((prev) => ({ ...prev, [relDir]: false }));
      }
    },
    [cwd],
  );

  // Open every folder above a file so it shows in the tree.
  const expandParents = useCallback(
    async (filePath: string) => {
      const parts = filePath.split("/").filter(Boolean).slice(0, -1);
      let acc = "";
      for (const part of parts) {
        acc = acc ? `${acc}/${part}` : part;
        const dir = acc;
        setExpanded((prev) => ({ ...prev, [dir]: true }));
        await loadDir(dir).catch(() => {});
      }
    },
    [loadDir],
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
      const preferred =
        res.entries.find((e) => e.kind === "file" && /^readme\.md$/i.test(e.name)) ??
        res.entries.find((e) => e.kind === "file" && e.name === "package.json") ??
        res.entries.find((e) => e.kind === "file");
      const wanted = focusPathRef.current;
      if (wanted) {
        focusPathRef.current = undefined;
        onFocusConsumedRef.current?.();
        setSelectedPath(wanted);
        await expandParents(wanted);
      } else if (preferred) setSelectedPath(preferred.path);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to list files");
    } finally {
      setLoadingTree(false);
    }
  }, [cwd, expandParents]);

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
    setSvgMode("code");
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

  const toggleFolder = useCallback(
    async (dirPath: string) => {
      const nextOpen = !expanded[dirPath];
      setExpanded((prev) => ({ ...prev, [dirPath]: nextOpen }));
      if (nextOpen && !treeMap[dirPath]) {
        try {
          await loadDir(dirPath);
        } catch {
          // ignore load failures for inaccessible dirs
        }
      }
    },
    [expanded, treeMap, loadDir],
  );

  // Reveal a folder path from breadcrumb clicks
  const revealFolder = useCallback(
    async (dirPath: string) => {
      if (!dirPath) return;
      const parts = dirPath.split("/").filter(Boolean);
      let acc = "";
      for (const part of parts) {
        acc = acc ? `${acc}/${part}` : part;
        setExpanded((prev) => ({ ...prev, [acc]: true }));
        if (!treeMap[acc]) {
          await loadDir(acc).catch(() => {});
        }
      }
    },
    [treeMap, loadDir],
  );

  // Fuzzy match across ALL currently loaded entries in treeMap
  const fuzzyResults = useMemo(() => {
    const q = filter.trim();
    if (!q) return null;
    const allEntries: FileEntry[] = [];
    const seen = new Set<string>();
    for (const entries of Object.values(treeMap)) {
      for (const entry of entries) {
        if (!seen.has(entry.path)) {
          seen.add(entry.path);
          allEntries.push(entry);
        }
      }
    }
    return allEntries
      .map((entry) => {
        const pathMatch = fuzzyMatch(q, entry.path);
        const nameMatch = fuzzyMatch(q, entry.name);
        const bestScore = Math.max(
          pathMatch ? pathMatch.score : -1,
          nameMatch ? nameMatch.score + 60 : -1,
        );
        if (bestScore < 0) return null;
        return { entry, score: bestScore };
      })
      .filter((x): x is { entry: FileEntry; score: number } => x !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 120);
  }, [filter, treeMap]);

  // Flat list of visible file paths for ↑/↓ keyboard navigation
  const navigablePaths = useMemo(() => {
    if (fuzzyResults) {
      return fuzzyResults.filter((r) => r.entry.kind === "file").map((r) => r.entry.path);
    }
    const out: string[] = [];
    const walk = (dirPath: string) => {
      for (const entry of treeMap[dirPath] ?? []) {
        if (entry.kind === "file") {
          out.push(entry.path);
        } else if (expanded[entry.path]) {
          walk(entry.path);
        }
      }
    };
    walk("");
    return out;
  }, [fuzzyResults, treeMap, expanded]);

  const handleNavKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (navigablePaths.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const delta = e.key === "ArrowDown" ? 1 : -1;
      const idx = selectedPath ? navigablePaths.indexOf(selectedPath) : -1;
      const nextIdx =
        idx < 0
          ? delta > 0
            ? 0
            : navigablePaths.length - 1
          : Math.max(0, Math.min(navigablePaths.length - 1, idx + delta));
      const next = navigablePaths[nextIdx];
      if (next) {
        setSelectedPath(next);
        const btn = treeContainerRef.current?.querySelector<HTMLElement>(
          `[data-file-path="${CSS.escape(next)}"]`,
        );
        btn?.scrollIntoView({ block: "nearest" });
      }
    }
  };

  const lines = useMemo(
    () => (fileContent && !fileContent.binary ? fileContent.content.split("\n") : []),
    [fileContent],
  );

  const highlighted = useMemo(
    () => (fileContent && !fileContent.binary ? highlightLines(lines, fileContent.language) : []),
    [lines, fileContent],
  );

  const isSvgFile = Boolean(
    fileContent &&
      !fileContent.binary &&
      fileContent.name.toLowerCase().endsWith(".svg") &&
      fileContent.content.includes("<svg"),
  );

  const handleCopyPath = () => {
    if (!selectedPath) return;
    void navigator.clipboard?.writeText(selectedPath);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  const buildAskPrompt = (): string => {
    if (!fileContent) return `Inspect workspace \`${cwd}\`.`;
    if (fileContent.binary || fileContent.content.length > 4000) {
      return `Please inspect \`${fileContent.path}\` in workspace \`${cwd}\` and explain what it does or suggest improvements.`;
    }
    return `Please inspect \`${fileContent.path}\` in workspace \`${cwd}\` and explain what it does or point out any issues:\n\n\`\`\`${fileContent.language}\n${fileContent.content}\n\`\`\``;
  };

  const breadcrumbs = useMemo(() => {
    if (!fileContent?.path) return [];
    const parts = fileContent.path.split("/").filter(Boolean);
    return parts.map((name, idx) => ({
      name,
      path: parts.slice(0, idx + 1).join("/"),
      isLast: idx === parts.length - 1,
    }));
  }, [fileContent?.path]);

  const renderTree = (dirPath: string, depth: number): React.ReactNode => {
    const entries = treeMap[dirPath] ?? [];
    return entries.map((entry) => {
      const isDir = entry.kind === "dir";
      const isOpen = Boolean(expanded[entry.path]);
      const isLoadingDir = Boolean(loadingDirs[entry.path]);
      const isActive = selectedPath === entry.path;

      return (
        <div key={entry.path}>
          <button
            type="button"
            data-file-path={entry.path}
            onClick={() => (isDir ? void toggleFolder(entry.path) : setSelectedPath(entry.path))}
            style={{ paddingLeft: `${8 + depth * 13}px` }}
            className={cn(
              "w-full pr-2.5 py-1 flex items-center gap-1.5 text-left transition-colors duration-[90ms] cursor-pointer",
              isActive
                ? "bg-active text-primary font-medium"
                : "text-secondary hover:bg-hover hover:text-primary",
            )}
          >
            {isDir ? (
              <>
                {isLoadingDir ? (
                  <Spinner size={12} className="text-muted shrink-0" />
                ) : (
                  <ChevronRight
                    size={12}
                    strokeWidth={1.75}
                    className={cn(
                      "text-muted shrink-0 transition-transform duration-[140ms]",
                      isOpen && "rotate-90",
                    )}
                  />
                )}
                {isOpen ? (
                  <FolderOpen size={14} strokeWidth={1.75} className="text-secondary shrink-0" />
                ) : (
                  <Folder size={14} strokeWidth={1.75} className="text-muted shrink-0" />
                )}
              </>
            ) : (
              <>
                <span className="w-3 shrink-0" />
                <FileTypeIcon name={entry.name} />
              </>
            )}
            <span className="truncate font-mono text-[11.5px]">{entry.name}</span>
          </button>
          {isDir && isOpen && renderTree(entry.path, depth + 1)}
        </div>
      );
    });
  };

  const toolbarLeft = fileContent ? (
    <nav
      aria-label="File path breadcrumb"
      className="flex items-center gap-1 min-w-0 overflow-hidden text-[11.5px] font-mono"
    >
      {breadcrumbs.map((seg, idx) => (
        <Fragment key={seg.path}>
          {idx > 0 && <ChevronRight size={11} strokeWidth={1.75} className="text-muted/60 shrink-0" />}
          {seg.isLast ? (
            <span className="text-primary font-medium truncate">{seg.name}</span>
          ) : (
            <button
              type="button"
              onClick={() => void revealFolder(seg.path)}
              className="text-muted hover:text-primary truncate transition-colors duration-[90ms] cursor-pointer"
            >
              {seg.name}
            </button>
          )}
        </Fragment>
      ))}
    </nav>
  ) : (
    <span className="text-[11.5px] text-muted truncate">Files</span>
  );

  const toolbarRight = (
    <>
      {fileContent && (
        <>
          <span className="hidden sm:inline-flex text-[10.5px] font-mono px-1.5 py-0.5 rounded-[4px] bg-elevated border border-subtle text-muted">
            {fileContent.language}
          </span>
          <span className="hidden md:inline text-[10.5px] font-mono text-muted tabular-nums">
            {formatBytes(fileContent.size)}
          </span>
          {isSvgFile && (
            <SegmentedControl<"code" | "preview">
              aria-label="SVG display mode"
              size="sm"
              value={svgMode}
              onChange={setSvgMode}
              options={[
                { value: "code", label: "Code" },
                { value: "preview", label: "Preview" },
              ]}
            />
          )}
          <IconButton
            label="Copy relative path"
            tooltip={copied ? "Copied" : "Copy path"}
            size="xs"
            onClick={handleCopyPath}
            icon={
              copied ? (
                <Check size={13} strokeWidth={1.75} className="text-success-text" />
              ) : (
                <Copy size={13} strokeWidth={1.75} />
              )
            }
          />
          <BotActionMenu
            label="Ask bot about this file"
            variant="secondary"
            buildPrompt={buildAskPrompt}
          />
        </>
      )}

      <IconButton
        label="Refresh file tree"
        tooltip="Refresh files"
        size="xs"
        disabled={loadingTree || !cwd}
        onClick={() => void reloadRoot()}
        icon={
          <RefreshCw
            size={13.5}
            strokeWidth={1.75}
            className={loadingTree ? "animate-spin motion-reduce:animate-none" : undefined}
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
            icon={<Folder size={22} strokeWidth={1.75} />}
            title="Select a workspace"
            description="Choose a bot workspace or custom path in the toolbar to browse files."
          />
        </div>
      ) : (
        <div className="flex-1 flex min-h-0">
          {/* File Tree */}
          <div className="w-[236px] shrink-0 border-r border-subtle bg-sidebar/35 flex flex-col min-h-0">
            <div className="p-2 border-b border-subtle shrink-0">
              <Input
                size="sm"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                onKeyDown={handleNavKeyDown}
                placeholder="Fuzzy filter loaded files…"
                aria-label="Fuzzy filter loaded files"
                leftIcon={<Search size={12.5} strokeWidth={1.75} />}
                rightElement={
                  filter ? (
                    <button
                      type="button"
                      onClick={() => setFilter("")}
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
              ref={treeContainerRef}
              tabIndex={0}
              onKeyDown={handleNavKeyDown}
              className="flex-1 overflow-y-auto py-1 outline-none"
            >
              {error ? (
                <div className="p-3 text-ui-sm text-danger-text">{error}</div>
              ) : loadingTree ? (
                <div className="p-3 flex items-center gap-2 text-ui-sm text-muted">
                  <Spinner size={13} />
                  <span>Loading files…</span>
                </div>
              ) : fuzzyResults ? (
                fuzzyResults.length === 0 ? (
                  <div className="px-3 py-6 text-center text-ui-sm text-muted">
                    No matching loaded entries.
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    <div className="px-2.5 py-1 text-[10.5px] text-muted select-none">
                      {fuzzyResults.length} {fuzzyResults.length === 1 ? "match" : "matches"} in loaded folders
                    </div>
                    {fuzzyResults.map(({ entry }) => {
                      const isDir = entry.kind === "dir";
                      const isActive = selectedPath === entry.path;
                      const parent = entry.path.includes("/")
                        ? entry.path.slice(0, entry.path.lastIndexOf("/"))
                        : "";
                      return (
                        <button
                          key={entry.path}
                          type="button"
                          data-file-path={entry.path}
                          onClick={() => {
                            if (isDir) {
                              setFilter("");
                              void revealFolder(entry.path);
                            } else {
                              setSelectedPath(entry.path);
                            }
                          }}
                          className={cn(
                            "w-full px-2.5 py-1.5 flex items-center gap-2 text-left transition-colors duration-[90ms] cursor-pointer",
                            isActive
                              ? "bg-active text-primary"
                              : "text-secondary hover:bg-hover hover:text-primary",
                          )}
                        >
                          {isDir ? (
                            <Folder size={14} strokeWidth={1.75} className="text-muted shrink-0" />
                          ) : (
                            <FileTypeIcon name={entry.name} />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-[11.5px] font-mono truncate leading-tight">
                              {entry.name}
                            </div>
                            {parent && (
                              <div className="text-[10.5px] font-mono text-muted truncate leading-tight mt-0.5">
                                {parent}
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )
              ) : (
                renderTree("", 0)
              )}
            </div>
          </div>

          {/* File Viewer */}
          <div className="flex-1 min-w-0 flex flex-col min-h-0 bg-code-bg">
            {selectedPath && fileContent ? (
              loadingFile ? (
                <div className="h-full flex items-center justify-center gap-2 text-ui-sm text-muted">
                  <Spinner size={14} />
                  <span>Loading file…</span>
                </div>
              ) : fileContent.binary ? (
                <div className="h-full flex items-center justify-center">
                  <EmptyState
                    icon={
                      IMAGE_EXTS.has(getExtension(fileContent.name)) ? (
                        <FileImage size={24} strokeWidth={1.75} />
                      ) : (
                        <File size={24} strokeWidth={1.75} />
                      )
                    }
                    title="Binary file"
                    description={
                      <span>
                        <span className="font-mono text-primary">{fileContent.name}</span> (
                        {formatBytes(fileContent.size)}) cannot be previewed inline.
                      </span>
                    }
                  />
                </div>
              ) : isSvgFile && svgMode === "preview" ? (
                <div className="flex-1 min-h-0 overflow-auto p-6 flex items-center justify-center">
                  <div className="p-6 rounded-[8px] border border-subtle bg-surface max-w-full">
                    <img
                      src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(fileContent.content)}`}
                      alt={fileContent.name}
                      className="max-w-full max-h-[60vh] object-contain"
                    />
                  </div>
                </div>
              ) : (
                <div className="flex-1 min-h-0 overflow-auto font-mono text-[12px] leading-[1.6]">
                  <div className="min-w-max py-2">
                    {fileContent.truncated && (
                      <div className="mx-3 mb-2 px-2.5 py-1 rounded-[6px] bg-warning-soft border border-warning-border text-[11px] font-sans text-warning-text">
                        Showing first 512 KB of {formatBytes(fileContent.size)}.
                      </div>
                    )}
                    {highlighted.map((tokens, i) => (
                      <div key={i} className="flex hover:bg-hover/35">
                        <span className="w-12 shrink-0 text-right pr-3 select-none text-[11px] tabular-nums text-muted/55 border-r border-subtle/40">
                          {i + 1}
                        </span>
                        <span className="pl-3 pr-4 whitespace-pre select-text">
                          {tokens.length === 0 || (tokens.length === 1 && tokens[0].text === "") ? (
                            " "
                          ) : (
                            tokens.map((tok, ti) => (
                              <span key={ti} className={TOKEN_CLASSES[tok.kind]}>
                                {tok.text}
                              </span>
                            ))
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )
            ) : (
              <div className="h-full flex items-center justify-center">
                <EmptyState
                  compact
                  icon={<FileText size={20} strokeWidth={1.75} />}
                  title="Select a file to inspect"
                  description="Expand folders on the left or use the fuzzy filter."
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
