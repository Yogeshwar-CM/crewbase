import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api } from "../api";
import { ChatIcon, FileIcon, FolderIcon, MenuIcon, RefreshIcon } from "../components/Icons";
import { useReducedMotion } from "../components/ui";
import { Orb } from "../components/Orb";
import { crewStore } from "../store";
import type { Bot, LibraryItem, LibraryKind, LibraryListing } from "../types";
import { formatRelativeTime } from "../utils";

const KINDS: { id: LibraryKind; label: string }[] = [
  { id: "image", label: "Images" },
  { id: "document", label: "Documents" },
  { id: "code", label: "Code" },
  { id: "spreadsheet", label: "Spreadsheets" },
  { id: "media", label: "Audio and video" },
  { id: "other", label: "Other" },
];

const MAX_THUMBS = 40;

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

const PREVIEWABLE = /\.(png|jpe?g|gif|webp|avif|bmp|ico)$/i;

/**
 * Loads image previews through the API (the token can't ride on an <img> URL).
 * Keyed on path and modified time, so a rewritten file gets a fresh preview.
 */
function useThumbnails(items: LibraryItem[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const cache = useRef<Map<string, string>>(new Map());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const url of cache.current.values()) if (url) URL.revokeObjectURL(url);
      cache.current.clear();
    };
  }, []);

  useEffect(() => {
    const wanted = items
      .filter((i) => i.kind === "image" && PREVIEWABLE.test(i.name) && i.size < 8 * 1024 * 1024)
      .slice(0, MAX_THUMBS);
    const keys = new Set(wanted.map((i) => `${i.id}:${i.modifiedAt}`));
    // Drop previews that are no longer shown (or whose file changed).
    let dropped = false;
    for (const [key, url] of cache.current) {
      if (keys.has(key)) continue;
      if (url) URL.revokeObjectURL(url);
      cache.current.delete(key);
      dropped = true;
    }
    if (dropped) {
      setUrls((prev) => {
        const next: Record<string, string> = {};
        for (const [k, v] of Object.entries(prev)) if (keys.has(k)) next[k] = v;
        return next;
      });
    }
    for (const item of wanted) {
      const key = `${item.id}:${item.modifiedAt}`;
      if (cache.current.has(key)) continue;
      cache.current.set(key, "");
      api
        .libraryFileBlob(item.botId, item.path)
        .then((blob) => {
          // Gone from the list (or unmounted) while loading: throw it away.
          if (!mounted.current || !cache.current.has(key)) return;
          const url = URL.createObjectURL(blob);
          cache.current.set(key, url);
          setUrls((prev) => ({ ...prev, [key]: url }));
        })
        .catch(() => {
          cache.current.delete(key);
        });
    }
  }, [items]);

  return urls;
}

export function LibraryPage({
  bots,
  onOpenMobileSidebar,
  onSelectThread,
}: {
  bots: Bot[];
  onOpenMobileSidebar: () => void;
  onSelectThread: (threadId: string) => void;
}) {
  const reduced = useReducedMotion();
  const [kind, setKind] = useState<LibraryKind | null>(null);
  const [botId, setBotId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [listing, setListing] = useState<LibraryListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(query.trim()), 200);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .listLibrary({ kind: kind ?? undefined, botId: botId ?? undefined, q: debounced || undefined })
      .then((l) => {
        if (!cancelled) setListing(l);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Couldn't load the library");
      });
    return () => {
      cancelled = true;
    };
  }, [kind, botId, debounced, tick]);

  const botsById = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots]);
  const items = listing?.items ?? [];
  const thumbs = useThumbnails(items);

  const download = async (item: LibraryItem) => {
    try {
      const blob = await api.libraryFileBlob(item.botId, item.path);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = item.name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      crewStore.pushToast(e instanceof Error ? e.message : "Couldn't download that file", "error");
    }
  };

  const showInFiles = (item: LibraryItem) => {
    const bot = botsById.get(item.botId);
    if (!bot) return;
    crewStore.requestSplitPane({ direction: "horizontal", kind: "files", cwd: bot.workspace });
  };

  const filterButton = (active: boolean) =>
    `w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-[13px] transition-colors ${
      active ? "bg-active text-fg font-medium" : "text-fg-secondary hover:bg-hover hover:text-fg"
    }`;

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full bg-app">
      <header className="h-12 px-4 sm:px-6 flex items-center justify-between gap-3 border-b border-border-subtle shrink-0">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            className="md:hidden p-1.5 -ml-1.5 rounded-md text-fg-muted hover:text-fg hover:bg-hover"
            aria-label="Open sidebar"
          >
            <MenuIcon className="w-4 h-4" />
          </button>
          <h1 className="page-title plate text-fg m-0" data-t="Library">Library</h1>
          {listing && <span className="text-xs text-fg-muted tabular-nums">{listing.counts.total} files</span>}
        </div>
        <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setTick((n) => n + 1)}
          aria-label="Refresh"
          className="p-1.5 rounded-md text-fg-muted hover:text-fg hover:bg-hover"
        >
          <RefreshIcon className="w-3.5 h-3.5" />
        </button>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search files"
          aria-label="Search files"
          className="w-48 sm:w-64 px-3 py-1.5 rounded-lg bg-elevated border border-border-default focus:border-accent outline-none text-xs text-fg placeholder:text-fg-muted"
        />
        </div>
      </header>

      <div className="flex-1 min-h-0 flex">
        <aside className="hidden sm:block w-52 shrink-0 border-r border-border-subtle p-3 space-y-4 overflow-y-auto">
          <div className="space-y-0.5">
            <button type="button" onClick={() => setKind(null)} className={filterButton(kind === null)}>
              <span>All files</span>
              <span className="text-[11px] text-fg-muted tabular-nums">{listing?.counts.total ?? ""}</span>
            </button>
            {KINDS.map((k) => {
              const n = listing?.counts.kinds[k.id] ?? 0;
              if (!n && kind !== k.id) return null;
              return (
                <button key={k.id} type="button" onClick={() => setKind(k.id)} className={filterButton(kind === k.id)}>
                  <span>{k.label}</span>
                  <span className="text-[11px] text-fg-muted tabular-nums">{n}</span>
                </button>
              );
            })}
          </div>
          {bots.length > 1 && (
            <div className="space-y-0.5">
              <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">Bots</div>
              <button type="button" onClick={() => setBotId(null)} className={filterButton(botId === null)}>
                <span>Every bot</span>
              </button>
              {bots.map((b) => (
                <button key={b.id} type="button" onClick={() => setBotId(b.id)} className={filterButton(botId === b.id)}>
                  <span className="flex items-center gap-2 min-w-0">
                    <Orb seed={b.handle} size={22} />
                    <span className="truncate">{b.name}</span>
                  </span>
                  <span className="text-[11px] text-fg-muted tabular-nums">{listing?.counts.bots[b.id] ?? 0}</span>
                </button>
              ))}
            </div>
          )}
        </aside>

        <div className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6">
          {error && (
            <div role="alert" className="mb-4 px-3 py-2 rounded-lg bg-danger-soft border border-danger-border text-xs text-danger-text">
              {error}
            </div>
          )}

          {!listing && !error ? (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3" aria-busy="true">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="h-40 rounded-xl bg-surface border border-border-subtle animate-pulse" />
              ))}
            </div>
          ) : items.length === 0 && listing ? (
            <div className="py-16 text-center space-y-1">
              {bots.length > 0 && (
                <div className="flex items-end justify-center pb-4" aria-hidden="true">
                  {bots.slice(0, 4).map((b, i) => (
                    <span key={b.id} className="crew-lineup" style={{ zIndex: 4 - i, animationDelay: `${i * 70}ms` }}>
                      <Orb seed={b.handle} size={64} state={i === 0 ? "thinking" : "idle"} />
                    </span>
                  ))}
                </div>
              )}
              <div className="text-sm font-medium text-fg">
                {debounced || kind || botId ? "No files match" : "No files yet"}
              </div>
              <p className="text-xs text-fg-muted m-0">
                {debounced || kind || botId
                  ? "Try another search or filter."
                  : "Files your bots make in their folders show up here, with the chat they came from."}
              </p>
            </div>
          ) : (
            <motion.ul layout={!reduced && items.length <= 100} className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 m-0 p-0 list-none">
              <AnimatePresence initial={false}>
                {items.map((item, i) => {
                  const bot = botsById.get(item.botId);
                  const thumb = thumbs[`${item.id}:${item.modifiedAt}`];
                  return (
                    <motion.li
                      key={item.id}
                      layout={!reduced && items.length <= 100}
                      initial={reduced ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
                      transition={{ duration: 0.18, delay: reduced ? 0 : Math.min(i * 0.015, 0.2) }}
                      className="group rounded-xl bg-surface border border-border-subtle hover:border-border-default overflow-hidden flex flex-col transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => void download(item)}
                        title={`Download ${item.name}`}
                        className="h-28 flex items-center justify-center bg-elevated/60 overflow-hidden"
                      >
                        {thumb ? (
                          <img
                            src={thumb}
                            alt=""
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                            }}
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300" />
                        ) : (
                          <FileIcon className="w-7 h-7 text-fg-muted" />
                        )}
                      </button>
                      <div className="p-2.5 space-y-1 min-w-0">
                        <div className="text-xs font-medium text-fg truncate" title={item.path}>
                          {item.name}
                        </div>
                        <div className="text-[11px] text-fg-muted truncate">
                          {bot?.name ?? "Bot"} · {formatBytes(item.size)} · {formatRelativeTime(item.modifiedAt)}
                        </div>
                        <div className="flex items-center gap-1 pt-0.5 opacity-70 group-hover:opacity-100 transition-opacity">
                          {item.source && (
                            <button
                              type="button"
                              onClick={() => onSelectThread(item.source!.threadId)}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-fg-secondary hover:text-fg hover:bg-hover"
                            >
                              <ChatIcon className="w-3 h-3" /> Chat
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => showInFiles(item)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-fg-secondary hover:text-fg hover:bg-hover"
                          >
                            <FolderIcon className="w-3 h-3" /> Folder
                          </button>
                        </div>
                      </div>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </motion.ul>
          )}
          {listing?.truncated && (
            <p className="text-[11px] text-fg-muted mt-4 m-0">Showing the newest files. Search or filter to find older ones.</p>
          )}
        </div>
      </div>
    </div>
  );
}
