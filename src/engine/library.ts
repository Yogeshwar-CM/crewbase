import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Store } from "../core/db.js";
import type { Bot } from "../core/types.js";

export type LibraryKind = "image" | "document" | "code" | "spreadsheet" | "media" | "other";

export interface LibraryItem {
  /** Stable id: `<botId>:<relative path>`. */
  id: string;
  botId: string;
  /** Path relative to the bot's workspace, with forward slashes. */
  path: string;
  name: string;
  kind: LibraryKind;
  size: number;
  modifiedAt: string;
  /** The most recent run that touched this file, when one did. */
  source: { runId: string; threadId: string; messageId: string | null; at: string } | null;
}

export interface LibraryQuery {
  botId?: string;
  kind?: LibraryKind;
  q?: string;
  limit?: number;
}

export interface LibraryListing {
  items: LibraryItem[];
  /** Files per kind and per bot before the kind/bot filters, for the sidebar counts. */
  counts: { kinds: Record<LibraryKind, number>; bots: Record<string, number>; total: number };
  truncated: boolean;
}

const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".turbo",
  ".cache",
  "dist",
  "build",
  "release",
  "coverage",
  "__pycache__",
  ".venv",
  "venv",
  "target",
]);

const KINDS: Record<string, LibraryKind> = {};
const register = (kind: LibraryKind, exts: string) => exts.split(" ").forEach((e) => (KINDS[`.${e}`] = kind));
register("image", "png jpg jpeg gif webp svg avif bmp ico heic");
register("document", "md mdx txt pdf doc docx rtf odt html htm pptx ppt key epub");
register("spreadsheet", "csv tsv xlsx xls ods numbers parquet");
register("media", "mp3 wav m4a ogg flac mp4 mov webm mkv avi");
register(
  "code",
  "ts tsx js jsx mjs cjs py rb go rs java kt swift c h cc cpp hpp cs php sh bash zsh fish ps1 sql json yaml yml toml ini xml css scss less vue svelte lua r jl dart ex exs erl hs scala tf ipynb",
);

export function kindOf(name: string): LibraryKind {
  return KINDS[extname(name).toLowerCase()] ?? "other";
}

const MAX_FILES_PER_BOT = 3000;
const MAX_DEPTH = 6;

function walk(root: string, visit: (abs: string, size: number, mtimeMs: number) => boolean): boolean {
  const stack: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
  while (stack.length) {
    const { dir, depth } = stack.pop()!;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && depth < MAX_DEPTH) stack.push({ dir: abs, depth: depth + 1 });
      } else if (entry.isFile()) {
        let stat;
        try {
          stat = lstatSync(abs);
        } catch {
          continue;
        }
        if (!visit(abs, stat.size, stat.mtimeMs)) return false;
      }
    }
  }
  return true;
}

const PATH_KEYS = ["file_path", "filePath", "path", "notebook_path", "target_file"];

/** Absolute path -> most recent run whose tool call named it, for one bot. */
function touchedFiles(store: Store, bot: Bot, root: string): Map<string, LibraryItem["source"]> {
  const rows = store.db
    .prepare(
      `select r.id as run_id, r.thread_id, r.message_id, r.started_at, e.event
         from run_events e join runs r on r.id = e.run_id
        where r.bot_id = ? and e.event like '{"type":"tool"%'
        order by r.started_at desc
        limit 5000`,
    )
    .all(bot.id) as Array<{ run_id: string; thread_id: string; message_id: string | null; started_at: string; event: string }>;
  const map = new Map<string, LibraryItem["source"]>();
  for (const row of rows) {
    let input: unknown;
    try {
      input = (JSON.parse(row.event) as { input?: unknown }).input;
    } catch {
      continue;
    }
    if (!input || typeof input !== "object") continue;
    for (const key of PATH_KEYS) {
      const value = (input as Record<string, unknown>)[key];
      if (typeof value !== "string" || !value.trim()) continue;
      const abs = isAbsolute(value) ? resolve(value) : resolve(root, value);
      if (!map.has(abs)) map.set(abs, { runId: row.run_id, threadId: row.thread_id, messageId: row.message_id, at: row.started_at });
    }
  }
  return map;
}

/** Every file in every bot's workspace, newest first. */
export function listLibrary(store: Store, query: LibraryQuery = {}): LibraryListing {
  const limit = Math.min(Math.max(query.limit ?? 500, 1), 2000);
  const needle = query.q?.trim().toLowerCase() ?? "";
  const all: LibraryItem[] = [];
  let truncated = false;
  const seenRoots = new Set<string>();

  for (const bot of store.listBots()) {
    if (!existsSync(bot.workspace)) continue;
    let root: string;
    try {
      root = realpathSync(bot.workspace);
    } catch {
      continue;
    }
    // Two bots sharing one workspace would list every file twice.
    if (seenRoots.has(root)) continue;
    seenRoots.add(root);
    const touched = touchedFiles(store, bot, root);
    let count = 0;
    const complete = walk(root, (abs, size, mtimeMs) => {
      const rel = relative(root, abs).split(sep).join("/");
      const name = rel.slice(rel.lastIndexOf("/") + 1);
      all.push({
        id: `${bot.id}:${rel}`,
        botId: bot.id,
        path: rel,
        name,
        kind: kindOf(name),
        size,
        modifiedAt: new Date(mtimeMs).toISOString(),
        source: touched.get(abs) ?? touched.get(resolve(bot.workspace, rel)) ?? null,
      });
      return ++count < MAX_FILES_PER_BOT;
    });
    if (!complete) truncated = true;
  }

  const matchesText = needle ? all.filter((i) => i.path.toLowerCase().includes(needle)) : all;
  const counts: LibraryListing["counts"] = {
    kinds: { image: 0, document: 0, code: 0, spreadsheet: 0, media: 0, other: 0 },
    bots: {},
    total: matchesText.length,
  };
  for (const item of matchesText) {
    counts.kinds[item.kind]++;
    counts.bots[item.botId] = (counts.bots[item.botId] ?? 0) + 1;
  }
  const items = matchesText
    .filter((i) => (!query.kind || i.kind === query.kind) && (!query.botId || i.botId === query.botId))
    .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  if (items.length > limit) truncated = true;
  return { items: items.slice(0, limit), counts, truncated };
}

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".pdf": "application/pdf",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
};

/**
 * Content type for serving a library file. SVG and HTML are served as plain text so a
 * file a bot wrote can never run script in the dashboard's origin.
 */
export function mimeOf(name: string): string {
  return MIME[extname(name).toLowerCase()] ?? "application/octet-stream";
}

/** Resolves a library path inside a bot's workspace, refusing anything that escapes it. */
export function resolveLibraryFile(bot: Bot, relPath: string): string | null {
  if (!relPath || !existsSync(bot.workspace)) return null;
  const root = realpathSync(bot.workspace);
  const full = resolve(root, relPath.replace(/^\/+/, ""));
  if (!full.startsWith(root + sep)) return null;
  if (!existsSync(full)) return null;
  const real = realpathSync(full);
  if (!real.startsWith(root + sep) || !lstatSync(real).isFile()) return null;
  return real;
}
