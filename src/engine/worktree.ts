import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { UserError } from "./crew.js";

export interface WorktreeInfo {
  path: string;
  branch: string;
}

export interface WorktreeSafety {
  safe: boolean;
  reason?: string;
}

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function slugify(text: string): string {
  const clean = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return clean || "session";
}

export function resolveGitRoot(dir: string): string | null {
  if (!dir || !existsSync(dir)) return null;
  try {
    return git(dir, ["rev-parse", "--show-toplevel"]);
  } catch {
    return null;
  }
}

/**
 * Creates a per-thread git worktree under `worktreesRoot` branched from the
 * workspace repo's current HEAD. Never modifies the main working copy.
 */
export function createThreadWorktree(
  workspaceDir: string,
  worktreesRoot: string,
  threadId: string,
  label?: string,
): WorktreeInfo {
  const repoRoot = resolveGitRoot(workspaceDir);
  if (!repoRoot) {
    throw new UserError("This bot's workspace is not a git repository, so an isolated worktree cannot be created.");
  }
  try {
    git(repoRoot, ["rev-parse", "--verify", "HEAD"]);
  } catch {
    throw new UserError("The git repository has no commits yet; commit once before creating a worktree.");
  }

  mkdirSync(worktreesRoot, { recursive: true, mode: 0o700 });
  const shortId = threadId.replace(/[^a-z0-9]/gi, "").slice(0, 8) || "wt";
  const slug = slugify(label ?? "session");
  const branch = `crewbase/${slug}-${shortId}`;
  const wtPath = join(worktreesRoot, `${slug}-${shortId}`);

  try {
    git(repoRoot, ["worktree", "add", "-b", branch, wtPath, "HEAD"]);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new UserError(`Failed to create git worktree: ${msg}`);
  }
  return { path: wtPath, branch };
}

/**
 * Checks whether a worktree is strictly safe to delete:
 * 1) working tree must be completely clean (no staged, unstaged, or untracked files)
 * 2) branch must have zero commits unmerged into the main repo's current HEAD
 */
export function inspectWorktreeSafety(
  workspaceDir: string,
  worktreePath: string,
  branch: string,
): WorktreeSafety {
  if (!existsSync(worktreePath)) return { safe: true };

  try {
    const status = git(worktreePath, ["status", "--porcelain"]);
    if (status.length > 0) {
      return { safe: false, reason: "Worktree has uncommitted or untracked changes" };
    }
  } catch {
    return { safe: false, reason: "Unable to verify worktree git status" };
  }

  const repoRoot = resolveGitRoot(workspaceDir);
  if (!repoRoot) {
    return { safe: false, reason: "Unable to resolve main git repository" };
  }

  try {
    const aheadRaw = git(repoRoot, ["rev-list", "--count", `HEAD..${branch}`]);
    const ahead = Number.parseInt(aheadRaw, 10);
    if (!Number.isFinite(ahead) || ahead > 0) {
      return { safe: false, reason: `Worktree branch has ${ahead || "unverified"} unmerged commit(s)` };
    }
  } catch {
    return { safe: false, reason: "Unable to verify whether worktree branch is merged" };
  }

  return { safe: true };
}

/**
 * Removes a thread's git worktree ONLY if it has no uncommitted changes and no unmerged commits.
 * If unsafe, leaves the worktree and branch untouched on disk and reports why.
 */
export function removeThreadWorktree(
  workspaceDir: string,
  worktreePath: string,
  branch: string,
): { removed: boolean; keptReason?: string } {
  if (!existsSync(worktreePath)) return { removed: true };

  const safety = inspectWorktreeSafety(workspaceDir, worktreePath, branch);
  if (!safety.safe) {
    return { removed: false, keptReason: safety.reason };
  }

  const repoRoot = resolveGitRoot(workspaceDir);
  if (!repoRoot) {
    return { removed: false, keptReason: "Main git repository unavailable" };
  }

  try {
    git(repoRoot, ["worktree", "remove", worktreePath]);
    // Lowercase -d enforces git's own merged check as a second line of defense.
    git(repoRoot, ["branch", "-d", branch]);
    return { removed: true };
  } catch (err) {
    return {
      removed: false,
      keptReason: err instanceof Error ? err.message : "Failed to remove worktree safely",
    };
  }
}
