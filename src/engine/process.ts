import { spawn, type ChildProcess, type StdioOptions } from "node:child_process";

/**
 * Signals the CLI's whole process group: the leader may have exited or spawned
 * background children (shells, test runners) that must not be orphaned.
 */
export function killProcessTree(child: ChildProcess, signal: NodeJS.Signals): void {
  if (!child.pid) return;
  try {
    if (process.platform !== "win32") process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // already gone
    }
  }
}

/**
 * Terminates a child process group with SIGTERM and escalates to SIGKILL if it
 * hasn't exited within `graceMs`.
 */
export function terminateProcessTree(child: ChildProcess, graceMs = 1500): void {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  try {
    child.stdin?.end();
  } catch {
    // ignore
  }
  killProcessTree(child, "SIGTERM");
  const timer = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) {
      killProcessTree(child, "SIGKILL");
    }
  }, graceMs);
  timer.unref();
}

export function spawnDetached(
  cmd: string,
  args: string[],
  opts: {
    cwd: string;
    env?: Record<string, string>;
    stdio: StdioOptions;
  },
): ChildProcess {
  return spawn(cmd, args, {
    cwd: opts.cwd,
    env: { ...process.env, ...opts.env, CREWBASE: "1" },
    stdio: opts.stdio,
    detached: process.platform !== "win32",
  });
}
