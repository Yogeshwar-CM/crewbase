import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { UserError } from "../engine/crew.js";

export interface TerminalChunk {
  seq: number;
  kind: "cmd" | "stdout" | "stderr" | "system";
  text: string;
  ts: string;
}

export interface TerminalSnapshot {
  id: string;
  cwd: string;
  running: boolean;
  lastExitCode: number | null;
  chunks: TerminalChunk[];
}

interface ManagedTerminal {
  id: string;
  cwd: string;
  proc: ChildProcess | null;
  lastExitCode: number | null;
  seq: number;
  chunks: TerminalChunk[];
  listeners: Set<(chunk: TerminalChunk | { kind: "state"; cwd: string; running: boolean; exitCode: number | null }) => void>;
}

const MAX_CHUNKS = 800;

export class TerminalManager {
  private readonly terminals = new Map<string, ManagedTerminal>();

  create(rawCwd?: string): TerminalSnapshot {
    const target = rawCwd?.trim() ? resolve(rawCwd.trim()) : homedir();
    const cwd = existsSync(target) && lstatSync(target).isDirectory() ? realpathSync(target) : homedir();
    const id = randomUUID();
    const term: ManagedTerminal = {
      id,
      cwd,
      proc: null,
      lastExitCode: null,
      seq: 0,
      chunks: [],
      listeners: new Set(),
    };
    this.terminals.set(id, term);
    return this.snapshot(term);
  }

  get(id: string): TerminalSnapshot | undefined {
    const term = this.terminals.get(id);
    return term ? this.snapshot(term) : undefined;
  }

  clear(id: string): void {
    const term = this.require(id);
    term.chunks = [];
  }

  close(id: string): void {
    const term = this.terminals.get(id);
    if (!term) return;
    if (term.proc && !term.proc.killed) {
      this.killProcess(term.proc);
    }
    term.listeners.clear();
    this.terminals.delete(id);
  }

  closeAll(): void {
    for (const id of [...this.terminals.keys()]) {
      this.close(id);
    }
  }

  subscribe(
    id: string,
    fn: (event: TerminalChunk | { kind: "state"; cwd: string; running: boolean; exitCode: number | null }) => void,
  ): () => void {
    const term = this.require(id);
    term.listeners.add(fn);
    return () => term.listeners.delete(fn);
  }

  exec(id: string, rawCommand: string): TerminalSnapshot {
    const term = this.require(id);
    const command = rawCommand.trim();
    if (!command) return this.snapshot(term);

    if (term.proc && !term.proc.killed) {
      throw new UserError("A command is already running in this terminal. Stop it first or send input.");
    }

    this.pushChunk(term, "cmd", command);

    // Handle pure `cd <dir>` directly so cwd updates instantaneously
    const cdMatch = command.match(/^cd(?:\s+(.*))?$/);
    if (cdMatch && !/[;&|<>]/.test(command)) {
      const arg = (cdMatch[1] ?? "").trim().replace(/^["']|["']$/g, "");
      const nextRaw = !arg || arg === "~" ? homedir() : arg.startsWith("~/") ? resolve(homedir(), arg.slice(2)) : resolve(term.cwd, arg);
      if (!existsSync(nextRaw) || !lstatSync(nextRaw).isDirectory()) {
        this.pushChunk(term, "stderr", `cd: no such directory: ${arg || "~"}\n`);
        term.lastExitCode = 1;
      } else {
        term.cwd = realpathSync(nextRaw);
        term.lastExitCode = 0;
      }
      this.emitState(term);
      return this.snapshot(term);
    }

    const isWin = process.platform === "win32";
    const shell = isWin ? process.env.ComSpec || "cmd.exe" : process.env.SHELL || "/bin/zsh";
    const marker = `__CREWBASE_PWD_${randomUUID().replace(/-/g, "")}__`;

    // Wrap command so trailing cwd changes (`cd foo && ls`) persist cleanly across invocations
    const wrapped = isWin
      ? `${command} & echo ${marker}%CD%`
      : `{ ${command}\n}; __cb_ec=$?; printf "\\n${marker}%s\\n" "$PWD"; exit $__cb_ec`;
    const args = isWin ? ["/d", "/s", "/c", wrapped] : ["-lc", wrapped];

    const child = spawn(shell, args, {
      cwd: term.cwd,
      detached: !isWin,
      env: {
        ...process.env,
        TERM: "xterm-256color",
        FORCE_COLOR: "1",
        CLICOLOR: "1",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    term.proc = child;
    this.emitState(term);

    let carry = "";
    const handleOut = (kind: "stdout" | "stderr", buf: Buffer) => {
      let text = buf.toString("utf8");
      if (kind === "stdout") {
        text = carry + text;
        carry = "";
        const idx = text.indexOf(marker);
        if (idx !== -1) {
          const before = text.slice(0, idx).replace(/\n$/, "");
          const rest = text.slice(idx + marker.length);
          const nl = rest.indexOf("\n");
          const pwdLine = (nl === -1 ? rest : rest.slice(0, nl)).trim();
          if (pwdLine && existsSync(pwdLine) && lstatSync(pwdLine).isDirectory()) {
            term.cwd = realpathSync(pwdLine);
          }
          if (before) this.pushChunk(term, "stdout", before + "\n");
          const after = nl === -1 ? "" : rest.slice(nl + 1);
          if (after) this.pushChunk(term, "stdout", after);
          return;
        }
        // Hold back a potential partial marker prefix at the end of the buffer
        const maybeStart = text.lastIndexOf("__CREWBASE_PWD_");
        if (maybeStart !== -1 && text.length - maybeStart < marker.length + 256) {
          carry = text.slice(maybeStart);
          text = text.slice(0, maybeStart);
        }
      }
      if (text) this.pushChunk(term, kind, text);
    };

    child.stdout?.on("data", (buf: Buffer) => handleOut("stdout", buf));
    child.stderr?.on("data", (buf: Buffer) => handleOut("stderr", buf));

    child.on("error", (err) => {
      this.pushChunk(term, "stderr", `${err.message}\n`);
      if (term.proc === child) {
        term.proc = null;
        term.lastExitCode = 1;
        this.emitState(term);
      }
    });

    child.on("close", (code, signal) => {
      if (carry) {
        const clean = carry.replace(new RegExp(`${marker}[^\n]*\n?`, "g"), "");
        if (clean) this.pushChunk(term, "stdout", clean);
        carry = "";
      }
      if (term.proc === child) {
        term.proc = null;
        term.lastExitCode = code ?? (signal ? 130 : 0);
        if (signal) {
          this.pushChunk(term, "system", `Process terminated (${signal})\n`);
        }
        this.emitState(term);
      }
    });

    return this.snapshot(term);
  }

  sendInput(id: string, data: string): void {
    const term = this.require(id);
    if (!term.proc || term.proc.killed) {
      throw new UserError("No running process in this terminal");
    }
    term.proc.stdin?.write(data);
  }

  interrupt(id: string): void {
    const term = this.require(id);
    if (!term.proc || term.proc.killed) return;
    this.killProcess(term.proc);
  }

  private killProcess(child: ChildProcess): void {
    try {
      if (process.platform !== "win32" && child.pid) {
        process.kill(-child.pid, "SIGINT");
        setTimeout(() => {
          try {
            if (!child.killed && child.pid) process.kill(-child.pid, "SIGKILL");
          } catch {
            // already exited
          }
        }, 1200);
      } else {
        child.kill("SIGINT");
      }
    } catch {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
  }

  private require(id: string): ManagedTerminal {
    const term = this.terminals.get(id);
    if (!term) throw new UserError(`Terminal session not found: ${id}`);
    return term;
  }

  private pushChunk(term: ManagedTerminal, kind: TerminalChunk["kind"], text: string): void {
    const chunk: TerminalChunk = {
      seq: ++term.seq,
      kind,
      text,
      ts: new Date().toISOString(),
    };
    term.chunks.push(chunk);
    if (term.chunks.length > MAX_CHUNKS) {
      term.chunks.splice(0, term.chunks.length - MAX_CHUNKS);
    }
    for (const fn of term.listeners) fn(chunk);
  }

  private emitState(term: ManagedTerminal): void {
    const ev = { kind: "state" as const, cwd: term.cwd, running: Boolean(term.proc), exitCode: term.lastExitCode };
    for (const fn of term.listeners) fn(ev);
  }

  private snapshot(term: ManagedTerminal): TerminalSnapshot {
    return {
      id: term.id,
      cwd: term.cwd,
      running: Boolean(term.proc),
      lastExitCode: term.lastExitCode,
      chunks: [...term.chunks],
    };
  }
}
