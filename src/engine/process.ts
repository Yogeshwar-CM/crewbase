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

/** Terminates a child process group with SIGTERM, then SIGKILLs whatever is left after `graceMs`. */
export function terminateProcessTree(child: ChildProcess, graceMs = 1500): void {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  try {
    child.stdin?.end();
  } catch {
    // ignore
  }
  killProcessTree(child, "SIGTERM");
  // Always sweep the group: the CLI may exit on SIGTERM while a tool it started ignores it.
  const timer = setTimeout(() => killProcessTree(child, "SIGKILL"), graceMs);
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
  const env: NodeJS.ProcessEnv = { ...process.env, ...opts.env, CREWBASE: "1" };
  // Inside the desktop app process.execPath is Electron, not Node. Scripts we run with it (the demo
  // agent) need Electron to behave as plain Node, or it would open a second app instead.
  if (cmd === process.execPath && process.versions.electron) env.ELECTRON_RUN_AS_NODE = "1";
  return spawn(cmd, args, {
    cwd: opts.cwd,
    env,
    stdio: opts.stdio,
    detached: process.platform !== "win32",
  });
}
