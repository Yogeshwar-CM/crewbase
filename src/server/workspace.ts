import { execFile } from "node:child_process";
import { existsSync, lstatSync, opendirSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { UserError } from "../engine/crew.js";

const execFileAsync = promisify(execFile);

const IGNORED_DIRS = new Set([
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

const MAX_FILE_BYTES = 512 * 1024;
const MAX_DIFF_BYTES = 1024 * 1024;

export interface FileEntry {
  name: string;
  path: string;
  kind: "file" | "dir";
  size?: number;
}

export interface FileContent {
  path: string;
  name: string;
  size: number;
  binary: boolean;
  truncated: boolean;
  language: string;
  content: string;
}

export interface DiffFileEntry {
  path: string;
  status: "modified" | "added" | "deleted" | "renamed" | "untracked";
  staged: boolean;
  unstaged: boolean;
  additions: number;
  deletions: number;
}

export interface RepoDiffSummary {
  isGitRepo: boolean;
  root: string;
  branch: string;
  files: DiffFileEntry[];
  totalAdditions: number;
  totalDeletions: number;
}

export interface PrSummary {
  number: number;
  title: string;
  state: string;
  isDraft: boolean;
  author: string;
  headRefName: string;
  baseRefName: string;
  updatedAt: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  reviewDecision: string;
  url: string;
  labels: { name: string; color: string }[];
  checksState: "pass" | "fail" | "pending" | "none";
}

export interface PrDetail extends PrSummary {
  body: string;
  comments: { author: string; body: string; createdAt: string }[];
  checks: { name: string; status: string; conclusion: string; url: string }[];
  diff: string;
}

function assertWorkspace(rawCwd: string): string {
  const cwd = rawCwd?.trim();
  if (!cwd) throw new UserError("cwd is required");
  const resolved = resolve(cwd);
  if (!existsSync(resolved) || !lstatSync(resolved).isDirectory()) {
    throw new UserError(`Workspace directory not found: ${cwd}`);
  }
  return realpathSync(resolved);
}

function safeResolveChild(root: string, relPath = ""): string {
  const cleaned = relPath.replace(/^\/+/, "");
  const full = resolve(root, cleaned);
  if (full !== root && !full.startsWith(root + sep)) {
    throw new UserError("Path escapes workspace root");
  }
  if (existsSync(full)) {
    const real = realpathSync(full);
    if (real !== root && !real.startsWith(root + sep)) {
      throw new UserError("Symlink escapes workspace root");
    }
    return real;
  }
  return full;
}

function detectLanguage(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    ".ts": "typescript",
    ".tsx": "tsx",
    ".js": "javascript",
    ".jsx": "jsx",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".json": "json",
    ".md": "markdown",
    ".css": "css",
    ".scss": "scss",
    ".html": "html",
    ".yml": "yaml",
    ".yaml": "yaml",
    ".py": "python",
    ".rs": "rust",
    ".go": "go",
    ".sh": "bash",
    ".zsh": "bash",
    ".sql": "sql",
    ".toml": "toml",
    ".xml": "xml",
    ".svg": "xml",
    ".env": "dotenv",
  };
  return map[ext] ?? "text";
}

export function listWorkspaceFiles(rawCwd: string, relDir = ""): { root: string; dir: string; entries: FileEntry[] } {
  const root = assertWorkspace(rawCwd);
  const target = safeResolveChild(root, relDir);
  if (!existsSync(target) || !lstatSync(target).isDirectory()) {
    throw new UserError(`Directory not found: ${relDir}`);
  }

  const rawEntries = readdirSync(target, { withFileTypes: true });
  const entries: FileEntry[] = [];
  for (const dirent of rawEntries) {
    if (dirent.name === ".DS_Store") continue;
    if (dirent.isDirectory() && IGNORED_DIRS.has(dirent.name)) continue;
    const full = join(target, dirent.name);
    const rel = relative(root, full).split(sep).join("/");
    if (dirent.isDirectory()) {
      entries.push({ name: dirent.name, path: rel, kind: "dir" });
    } else if (dirent.isFile()) {
      let size = 0;
      try {
        size = lstatSync(full).size;
      } catch {
        size = 0;
      }
      entries.push({ name: dirent.name, path: rel, kind: "file", size });
    }
  }

  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return {
    root,
    dir: relative(root, target).split(sep).join("/"),
    entries,
  };
}

export function readWorkspaceFile(rawCwd: string, relPath: string): FileContent {
  const root = assertWorkspace(rawCwd);
  if (!relPath?.trim()) throw new UserError("path is required");
  const full = safeResolveChild(root, relPath);
  if (!existsSync(full) || !lstatSync(full).isFile()) {
    throw new UserError(`File not found: ${relPath}`);
  }
  const stat = lstatSync(full);
  const raw = readFileSync(full);
  const truncated = raw.length > MAX_FILE_BYTES;
  const slice = truncated ? raw.subarray(0, MAX_FILE_BYTES) : raw;
  // Detect binary via NUL byte in the first 8KB
  const probe = slice.subarray(0, Math.min(slice.length, 8192));
  const binary = probe.includes(0);

  return {
    path: relative(root, full).split(sep).join("/"),
    name: basename(full),
    size: stat.size,
    binary,
    truncated,
    language: detectLanguage(full),
    content: binary ? "" : slice.toString("utf8"),
  };
}

async function runExec(cmd: string, args: string[], cwd: string, timeoutMs = 15_000): Promise<string> {
  const { stdout } = await execFileAsync(cmd, args, {
    cwd,
    timeout: timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return stdout;
}

function parseNumstat(output: string): Map<string, { additions: number; deletions: number }> {
  const map = new Map<string, { additions: number; deletions: number }>();
  for (const line of output.split("\n")) {
    if (!line.trim()) continue;
    const parts = line.split("\t");
    if (parts.length < 3) continue;
    const add = parts[0] === "-" ? 0 : Number.parseInt(parts[0], 10) || 0;
    const del = parts[1] === "-" ? 0 : Number.parseInt(parts[1], 10) || 0;
    const file = parts.slice(2).join("\t");
    const prev = map.get(file);
    map.set(file, {
      additions: (prev?.additions ?? 0) + add,
      deletions: (prev?.deletions ?? 0) + del,
    });
  }
  return map;
}

export async function getGitDiffSummary(rawCwd: string): Promise<RepoDiffSummary> {
  const cwd = assertWorkspace(rawCwd);
  let root: string;
  try {
    root = (await runExec("git", ["rev-parse", "--show-toplevel"], cwd)).trim();
  } catch {
    return { isGitRepo: false, root: cwd, branch: "", files: [], totalAdditions: 0, totalDeletions: 0 };
  }

  let branch = "HEAD";
  try {
    const b = (await runExec("git", ["branch", "--show-current"], root)).trim();
    branch = b || (await runExec("git", ["rev-parse", "--short", "HEAD"], root)).trim();
  } catch {
    branch = "unborn";
  }

  const [statusOut, unstagedNum, stagedNum] = await Promise.all([
    runExec("git", ["status", "--porcelain=v1", "-uall"], root).catch(() => ""),
    runExec("git", ["diff", "--numstat"], root).catch(() => ""),
    runExec("git", ["diff", "--cached", "--numstat"], root).catch(() => ""),
  ]);

  const unstagedStats = parseNumstat(unstagedNum);
  const stagedStats = parseNumstat(stagedNum);
  const files: DiffFileEntry[] = [];

  for (const line of statusOut.split("\n")) {
    if (line.length < 4) continue;
    const x = line[0];
    const y = line[1];
    let filePath = line.slice(3).trim();
    if (filePath.includes(" -> ")) {
      filePath = filePath.split(" -> ").pop()!.trim();
    }
    if (filePath.startsWith('"') && filePath.endsWith('"')) {
      filePath = filePath.slice(1, -1);
    }

    const isUntracked = x === "?" && y === "?";
    const staged = !isUntracked && x !== " ";
    const unstaged = !isUntracked && y !== " ";

    let status: DiffFileEntry["status"] = "modified";
    if (isUntracked) status = "untracked";
    else if (x === "A" || y === "A") status = "added";
    else if (x === "D" || y === "D") status = "deleted";
    else if (x === "R" || y === "R") status = "renamed";

    let additions = (unstagedStats.get(filePath)?.additions ?? 0) + (stagedStats.get(filePath)?.additions ?? 0);
    const deletions = (unstagedStats.get(filePath)?.deletions ?? 0) + (stagedStats.get(filePath)?.deletions ?? 0);

    if (isUntracked) {
      try {
        const full = join(root, filePath);
        if (existsSync(full) && lstatSync(full).isFile() && lstatSync(full).size < MAX_FILE_BYTES) {
          const text = readFileSync(full, "utf8");
          additions = text ? text.split("\n").length : 0;
        }
      } catch {
        // ignore
      }
    }

    files.push({ path: filePath, status, staged, unstaged, additions, deletions });
  }

  const totalAdditions = files.reduce((s, f) => s + f.additions, 0);
  const totalDeletions = files.reduce((s, f) => s + f.deletions, 0);

  return { isGitRepo: true, root, branch, files, totalAdditions, totalDeletions };
}

export async function getGitFileDiff(
  rawCwd: string,
  filePath?: string,
  staged = false,
): Promise<{ diff: string; truncated: boolean }> {
  const cwd = assertWorkspace(rawCwd);
  let root: string;
  try {
    root = (await runExec("git", ["rev-parse", "--show-toplevel"], cwd)).trim();
  } catch {
    throw new UserError("Not inside a git repository");
  }

  if (filePath) {
    // Check if untracked first
    const statusLine = (await runExec("git", ["status", "--porcelain=v1", "--", filePath], root).catch(() => "")).trim();
    if (statusLine.startsWith("??")) {
      const full = safeResolveChild(root, filePath);
      if (existsSync(full) && lstatSync(full).isFile()) {
        const raw = readFileSync(full);
        const isBinary = raw.subarray(0, Math.min(raw.length, 4096)).includes(0);
        if (isBinary) {
          return { diff: `Binary untracked file: ${filePath}`, truncated: false };
        }
        const text = raw.subarray(0, MAX_FILE_BYTES).toString("utf8");
        const lines = text.split("\n");
        const header = `diff --git a/${filePath} b/${filePath}\nnew file mode 100644\n--- /dev/null\n+++ b/${filePath}\n@@ -0,0 +1,${lines.length} @@\n`;
        const body = lines.map((l) => `+${l}`).join("\n");
        return { diff: header + body, truncated: raw.length > MAX_FILE_BYTES };
      }
    }
  }

  const args = ["diff", "--no-color"];
  if (staged) args.push("--cached");
  if (filePath) args.push("--", filePath);

  let diff = await runExec("git", args, root).catch(() => "");
  if (!diff && !staged && filePath) {
    // Fall back to staged diff if only staged changes exist for this file
    diff = await runExec("git", ["diff", "--no-color", "--cached", "--", filePath], root).catch(() => "");
  }

  const truncated = diff.length > MAX_DIFF_BYTES;
  return {
    diff: truncated ? diff.slice(0, MAX_DIFF_BYTES) : diff,
    truncated,
  };
}

function summarizeChecks(rollup: unknown): "pass" | "fail" | "pending" | "none" {
  if (!Array.isArray(rollup) || rollup.length === 0) return "none";
  let hasPending = false;
  for (const item of rollup as Record<string, unknown>[]) {
    const conclusion = String(item.conclusion ?? item.state ?? "").toUpperCase();
    const status = String(item.status ?? "").toUpperCase();
    if (["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED"].includes(conclusion)) {
      return "fail";
    }
    if (status && status !== "COMPLETED" && conclusion !== "SUCCESS" && conclusion !== "NEUTRAL" && conclusion !== "SKIPPED") {
      hasPending = true;
    }
    if (conclusion === "PENDING" || conclusion === "EXPECTED") {
      hasPending = true;
    }
  }
  return hasPending ? "pending" : "pass";
}

function mapPrSummary(raw: Record<string, unknown>): PrSummary {
  const authorObj = raw.author as { login?: string } | undefined;
  const labelsRaw = Array.isArray(raw.labels) ? (raw.labels as Record<string, unknown>[]) : [];
  return {
    number: Number(raw.number ?? 0),
    title: String(raw.title ?? ""),
    state: String(raw.state ?? "OPEN"),
    isDraft: Boolean(raw.isDraft),
    author: authorObj?.login ?? "unknown",
    headRefName: String(raw.headRefName ?? ""),
    baseRefName: String(raw.baseRefName ?? ""),
    updatedAt: String(raw.updatedAt ?? ""),
    additions: Number(raw.additions ?? 0),
    deletions: Number(raw.deletions ?? 0),
    changedFiles: Number(raw.changedFiles ?? 0),
    reviewDecision: String(raw.reviewDecision ?? ""),
    url: String(raw.url ?? ""),
    labels: labelsRaw.map((l) => ({ name: String(l.name ?? ""), color: String(l.color ?? "") })),
    checksState: summarizeChecks(raw.statusCheckRollup),
  };
}

export async function listPullRequests(
  rawCwd: string,
  state: "open" | "closed" | "merged" | "all" = "open",
): Promise<{ available: boolean; repo?: string; error?: string; prs: PrSummary[] }> {
  const cwd = assertWorkspace(rawCwd);
  const validStates = new Set(["open", "closed", "merged", "all"]);
  const safeState = validStates.has(state) ? state : "open";

  let repo = "";
  try {
    repo = (await runExec("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"], cwd)).trim();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      available: false,
      error: msg.includes("ENOENT")
        ? "GitHub CLI (gh) is not installed. Install with `brew install gh` and run `gh auth login`."
        : "No GitHub repository found for this workspace (or `gh auth login` required).",
      prs: [],
    };
  }

  try {
    const fields =
      "number,title,state,isDraft,author,headRefName,baseRefName,updatedAt,additions,deletions,changedFiles,reviewDecision,url,labels,statusCheckRollup";
    const out = await runExec("gh", ["pr", "list", "--state", safeState, "--limit", "30", "--json", fields], cwd);
    const list = JSON.parse(out || "[]") as Record<string, unknown>[];
    return { available: true, repo, prs: list.map(mapPrSummary) };
  } catch (err) {
    return {
      available: false,
      repo,
      error: err instanceof Error ? err.message : String(err),
      prs: [],
    };
  }
}

export async function getPullRequestDetail(rawCwd: string, prNumber: number): Promise<PrDetail> {
  const cwd = assertWorkspace(rawCwd);
  if (!Number.isInteger(prNumber) || prNumber <= 0) {
    throw new UserError("Invalid PR number");
  }

  const fields =
    "number,title,body,state,isDraft,author,headRefName,baseRefName,updatedAt,additions,deletions,changedFiles,reviewDecision,url,labels,statusCheckRollup,comments";
  const [viewOut, diffOut] = await Promise.all([
    runExec("gh", ["pr", "view", String(prNumber), "--json", fields], cwd),
    runExec("gh", ["pr", "diff", String(prNumber)], cwd).catch(() => ""),
  ]);

  const raw = JSON.parse(viewOut) as Record<string, unknown>;
  const summary = mapPrSummary(raw);
  const rawComments = Array.isArray(raw.comments) ? (raw.comments as Record<string, unknown>[]) : [];
  const rawRollup = Array.isArray(raw.statusCheckRollup) ? (raw.statusCheckRollup as Record<string, unknown>[]) : [];

  return {
    ...summary,
    body: String(raw.body ?? ""),
    comments: rawComments.map((c) => ({
      author: (c.author as { login?: string } | undefined)?.login ?? "unknown",
      body: String(c.body ?? ""),
      createdAt: String(c.createdAt ?? ""),
    })),
    checks: rawRollup.map((ch) => ({
      name: String(ch.name ?? ch.context ?? "check"),
      status: String(ch.status ?? ch.state ?? ""),
      conclusion: String(ch.conclusion ?? ch.state ?? ""),
      url: String(ch.detailsUrl ?? ch.targetUrl ?? ""),
    })),
    diff: diffOut.length > MAX_DIFF_BYTES ? diffOut.slice(0, MAX_DIFF_BYTES) : diffOut,
  };
}

export interface FileSearchHit {
  /** Absolute workspace folder the file is in. */
  root: string;
  /** Path relative to root, with "/" separators. */
  path: string;
  name: string;
  botId: string;
  botName: string;
}

/**
 * Finds files whose name contains `query` in the given bot workspaces.
 * Bounded: skips the usual build and dependency folders, never follows
 * symlinks, and stops after `maxEntries` entries per workspace.
 */
export function searchWorkspaceFileNames(
  workspaces: { root: string; botId: string; botName: string }[],
  query: string,
  opts: { limit?: number; maxEntries?: number; maxDepth?: number } = {},
): FileSearchHit[] {
  const raw = query.trim().toLowerCase();
  if (raw.length < 2) return [];
  const limit = opts.limit ?? 20;
  // One budget for the whole request, counted entry by entry (even inside one huge folder).
  let budget = opts.maxEntries ?? 10_000;
  const maxDepth = opts.maxDepth ?? 8;
  // Hidden files and folders (.env, .cache) only show when the query asks for them.
  const showHidden = raw.startsWith(".");
  const hits: FileSearchHit[] = [];
  const seenRoots = new Set<string>();

  for (const ws of workspaces) {
    if (budget <= 0 || hits.length >= limit) break;
    let root: string;
    try {
      root = realpathSync(ws.root);
    } catch {
      continue;
    }
    if (seenRoots.has(root)) continue;
    seenRoots.add(root);
    const queue: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }];
    for (let qi = 0; qi < queue.length && budget > 0 && hits.length < limit; qi++) {
      const { dir, depth } = queue[qi];
      let handle;
      try {
        handle = opendirSync(dir);
      } catch {
        continue;
      }
      try {
        let d;
        while (budget > 0 && hits.length < limit && (d = handle.readSync()) !== null) {
          budget--;
          if (d.name === ".DS_Store" || (!showHidden && d.name.startsWith("."))) continue;
          const full = join(dir, d.name);
          if (d.isDirectory()) {
            if (!IGNORED_DIRS.has(d.name) && depth < maxDepth) queue.push({ dir: full, depth: depth + 1 });
          } else if (d.isFile() && d.name.toLowerCase().includes(raw)) {
            hits.push({
              root,
              path: relative(root, full).split(sep).join("/"),
              name: d.name,
              botId: ws.botId,
              botName: ws.botName,
            });
          }
        }
      } catch {
        /* unreadable entry: skip the rest of this folder */
      } finally {
        handle.closeSync();
      }
    }
  }
  return hits;
}
