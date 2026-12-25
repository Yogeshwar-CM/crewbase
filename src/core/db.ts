import { classifyFailure } from "../providers/setup.js";
import { randomUUID } from "node:crypto";
import { chmodSync, closeSync, existsSync, openSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type {
  Bot,
  CrewEvent,
  Message,
  MessageRole,
  Routine,
  Run,
  RunStatus,
  Thread,
  ThreadKind,
} from "./types.js";

const SCHEMA = `
create table if not exists bots (
  id text primary key,
  handle text not null unique,
  name text not null,
  emoji text not null,
  job text not null,
  provider text not null,
  model text,
  permission text not null,
  workspace text not null,
  skills text not null default '[]',
  created_at text not null
);
create table if not exists threads (
  id text primary key,
  kind text not null,
  name text not null,
  bot_ids text not null,
  created_at text not null
);
create table if not exists messages (
  id text primary key,
  thread_id text not null references threads(id) on delete cascade,
  role text not null,
  bot_id text,
  text text not null,
  run_id text,
  created_at text not null
);
create index if not exists messages_thread on messages(thread_id, created_at);
create table if not exists runs (
  id text primary key,
  bot_id text not null,
  thread_id text not null,
  message_id text,
  routine_id text,
  status text not null,
  session_id text,
  error text,
  input_tokens integer,
  output_tokens integer,
  cost_usd real,
  started_at text not null,
  ended_at text
);
create index if not exists runs_thread on runs(thread_id, started_at);
create table if not exists run_events (
  run_id text not null,
  seq integer not null,
  event text not null,
  primary key (run_id, seq)
);
create table if not exists sessions (
  bot_id text not null,
  thread_id text not null,
  provider text not null,
  session_id text not null,
  updated_at text not null,
  primary key (bot_id, thread_id, provider)
);
create table if not exists routines (
  id text primary key,
  bot_id text not null,
  thread_id text not null,
  name text not null,
  schedule text not null,
  prompt text not null,
  enabled integer not null default 1,
  last_run_at text,
  created_at text not null
);
`;

type Row = Record<string, unknown>;

const now = () => new Date().toISOString();
const id = () => randomUUID();

function toBot(r: Row): Bot {
  return {
    id: r.id as string,
    handle: r.handle as string,
    name: r.name as string,
    emoji: r.emoji as string,
    job: r.job as string,
    provider: r.provider as Bot["provider"],
    model: (r.model as string | null) ?? null,
    permission: r.permission as Bot["permission"],
    workspace: r.workspace as string,
    skills: JSON.parse(r.skills as string),
    backup: r.backup ? (JSON.parse(r.backup as string) as Bot["backup"]) : null,
    createdAt: r.created_at as string,
  };
}

function toThread(r: Row): Thread {
  return {
    id: r.id as string,
    kind: r.kind as ThreadKind,
    name: r.name as string,
    botIds: JSON.parse(r.bot_ids as string),
    worktreePath: (r.worktree_path as string | null) ?? null,
    worktreeBranch: (r.worktree_branch as string | null) ?? null,
    createdAt: r.created_at as string,
  };
}

function toMessage(r: Row): Message {
  return {
    id: r.id as string,
    threadId: r.thread_id as string,
    role: r.role as MessageRole,
    botId: (r.bot_id as string | null) ?? null,
    text: r.text as string,
    runId: (r.run_id as string | null) ?? null,
    createdAt: r.created_at as string,
  };
}

function toRun(r: Row): Run {
  return {
    id: r.id as string,
    botId: r.bot_id as string,
    threadId: r.thread_id as string,
    messageId: (r.message_id as string | null) ?? null,
    routineId: (r.routine_id as string | null) ?? null,
    status: r.status as RunStatus,
    sessionId: (r.session_id as string | null) ?? null,
    error: (r.error as string | null) ?? null,
    inputTokens: (r.input_tokens as number | null) ?? null,
    outputTokens: (r.output_tokens as number | null) ?? null,
    costUsd: (r.cost_usd as number | null) ?? null,
    startedAt: r.started_at as string,
    endedAt: (r.ended_at as string | null) ?? null,
    viaBackup: Boolean(r.via_backup),
    errorKind: r.error ? classifyFailure(r.error as string) : null,
  };
}

function toRoutine(r: Row): Routine {
  return {
    id: r.id as string,
    botId: r.bot_id as string,
    threadId: r.thread_id as string,
    name: r.name as string,
    schedule: r.schedule as string,
    prompt: r.prompt as string,
    enabled: r.enabled === 1,
    lastRunAt: (r.last_run_at as string | null) ?? null,
    createdAt: r.created_at as string,
  };
}

export type NewBot = Omit<Bot, "id" | "createdAt">;

export interface MessageSearchHit {
  messageId: string;
  threadId: string;
  threadName: string;
  threadKind: "dm" | "channel";
  role: "user" | "bot";
  botId: string | null;
  snippet: string;
  createdAt: string;
}
export type NewRoutine = Omit<Routine, "id" | "createdAt" | "lastRunAt">;

export class Store {
  readonly db: DatabaseSync;

  constructor(file: string) {
    if (file !== ":memory:" && !existsSync(file)) {
      try {
        closeSync(openSync(file, "a", 0o600));
      } catch {
        // best effort on filesystems without POSIX modes
      }
    }
    this.db = new DatabaseSync(file);
    this.db.exec("pragma journal_mode = wal; pragma foreign_keys = on;");
    this.db.exec(SCHEMA);
    // Backward-compatible additive migrations for existing DB files.
    const runCols = this.db.prepare("pragma table_info(runs)").all() as Array<{ name: string }>;
    if (!runCols.some((c) => c.name === "via_backup")) this.db.exec("alter table runs add column via_backup integer not null default 0");
    const botCols = this.db.prepare("pragma table_info(bots)").all() as Array<{ name: string }>;
    if (!botCols.some((c) => c.name === "backup")) this.db.exec("alter table bots add column backup text");
    const threadCols = this.db.prepare("pragma table_info(threads)").all() as Array<{ name: string }>;
    if (!threadCols.some((c) => c.name === "worktree_path")) {
      this.db.exec("alter table threads add column worktree_path text");
    }
    if (!threadCols.some((c) => c.name === "worktree_branch")) {
      this.db.exec("alter table threads add column worktree_branch text");
    }
    if (!runCols.some((c) => c.name === "provider")) this.db.exec("alter table runs add column provider text");
    if (!runCols.some((c) => c.name === "model")) this.db.exec("alter table runs add column model text");
    this.db.exec("create index if not exists runs_started on runs(started_at)");
    if (file !== ":memory:") {
      for (const candidate of [file, `${file}-wal`, `${file}-shm`]) {
        if (!existsSync(candidate)) continue;
        try {
          chmodSync(candidate, 0o600);
        } catch {
          // best effort on filesystems without POSIX modes
        }
      }
    }
  }

  close(): void {
    this.db.close();
  }

  listBots(): Bot[] {
    return this.db.prepare("select * from bots order by created_at").all().map((r) => toBot(r as Row));
  }

  getBot(botId: string): Bot | undefined {
    const r = this.db.prepare("select * from bots where id = ?").get(botId);
    return r ? toBot(r as Row) : undefined;
  }

  getBotByHandle(handle: string): Bot | undefined {
    const r = this.db.prepare("select * from bots where handle = ? collate nocase").get(handle);
    return r ? toBot(r as Row) : undefined;
  }

  createBot(input: NewBot): Bot {
    const bot: Bot = { ...input, id: id(), createdAt: now() };
    this.db
      .prepare(
        "insert into bots (id, handle, name, emoji, job, provider, model, permission, workspace, skills, backup, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        bot.id,
        bot.handle,
        bot.name,
        bot.emoji,
        bot.job,
        bot.provider,
        bot.model,
        bot.permission,
        bot.workspace,
        JSON.stringify(bot.skills),
        bot.backup ? JSON.stringify(bot.backup) : null,
        bot.createdAt,
      );
    return bot;
  }

  updateBot(botId: string, patch: Partial<NewBot>): Bot | undefined {
    const current = this.getBot(botId);
    if (!current) return undefined;
    const next = { ...current, ...patch };
    this.db
      .prepare(
        "update bots set handle = ?, name = ?, emoji = ?, job = ?, provider = ?, model = ?, permission = ?, workspace = ?, skills = ?, backup = ? where id = ?",
      )
      .run(
        next.handle,
        next.name,
        next.emoji,
        next.job,
        next.provider,
        next.model,
        next.permission,
        next.workspace,
        JSON.stringify(next.skills),
        next.backup ? JSON.stringify(next.backup) : null,
        botId,
      );
    return next;
  }

  deleteBot(botId: string): void {
    this.db.prepare("delete from routines where bot_id = ?").run(botId);
    this.db.prepare("delete from sessions where bot_id = ?").run(botId);
    this.db.prepare("delete from bots where id = ?").run(botId);
  }

  listThreads(): Thread[] {
    return this.db.prepare("select * from threads order by created_at").all().map((r) => toThread(r as Row));
  }

  getThread(threadId: string): Thread | undefined {
    const r = this.db.prepare("select * from threads where id = ?").get(threadId);
    return r ? toThread(r as Row) : undefined;
  }

  findDm(botId: string): Thread | undefined {
    return this.listThreads().find((t) => t.kind === "dm" && t.botIds.length === 1 && t.botIds[0] === botId);
  }

  createThread(
    kind: ThreadKind,
    name: string,
    botIds: string[],
    opts?: { id?: string; worktreePath?: string | null; worktreeBranch?: string | null },
  ): Thread {
    const thread: Thread = {
      id: opts?.id ?? id(),
      kind,
      name,
      botIds,
      worktreePath: opts?.worktreePath ?? null,
      worktreeBranch: opts?.worktreeBranch ?? null,
      createdAt: now(),
    };
    this.db
      .prepare(
        "insert into threads (id, kind, name, bot_ids, worktree_path, worktree_branch, created_at) values (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        thread.id,
        kind,
        name,
        JSON.stringify(botIds),
        thread.worktreePath ?? null,
        thread.worktreeBranch ?? null,
        thread.createdAt,
      );
    return thread;
  }

  updateThread(threadId: string, patch: { name?: string; botIds?: string[] }): Thread | undefined {
    const current = this.getThread(threadId);
    if (!current) return undefined;
    const next = { ...current, ...patch };
    this.db
      .prepare("update threads set name = ?, bot_ids = ? where id = ?")
      .run(next.name, JSON.stringify(next.botIds), threadId);
    return next;
  }

  deleteThread(threadId: string): void {
    this.db.prepare("delete from threads where id = ?").run(threadId);
  }

  listMessages(threadId: string, limit = 200): Message[] {
    return this.db
      .prepare("select * from (select *, rowid as rn from messages where thread_id = ? order by created_at desc, rowid desc limit ?) order by created_at, rn")
      .all(threadId, limit)
      .map((r) => toMessage(r as Row));
  }

  /**
   * Case-insensitive text search across every thread's messages, newest first, with a short
   * snippet around the first match. Plain LIKE is plenty for a single user's local history.
   */
  searchMessages(query: string, limit = 30): MessageSearchHit[] {
    const q = query.trim();
    if (q.length < 2) return [];
    const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = this.db
      .prepare(
        `select m.id, m.thread_id, m.role, m.bot_id, m.text, m.created_at, t.name as thread_name, t.kind as thread_kind
           from messages m join threads t on t.id = m.thread_id
          where m.role != 'system' and m.text like ? escape '\\'
          order by m.created_at desc, m.rowid desc
          limit ?`,
      )
      .all(pattern, Math.min(Math.max(limit, 1), 100)) as Array<Record<string, string | null>>;
    const lower = q.toLowerCase();
    return rows.map((r) => {
      const text = String(r.text ?? "");
      const at = Math.max(0, text.toLowerCase().indexOf(lower));
      const start = Math.max(0, at - 50);
      const end = Math.min(text.length, at + q.length + 70);
      const snippet = `${start > 0 ? "…" : ""}${text.slice(start, end).replace(/\s+/g, " ").trim()}${end < text.length ? "…" : ""}`;
      return {
        messageId: String(r.id),
        threadId: String(r.thread_id),
        threadName: String(r.thread_name),
        threadKind: r.thread_kind === "channel" ? "channel" : "dm",
        role: r.role === "user" ? "user" : "bot",
        botId: r.bot_id ?? null,
        snippet,
        createdAt: String(r.created_at),
      };
    });
  }

  getMessage(messageId: string): Message | undefined {
    const r = this.db.prepare("select * from messages where id = ?").get(messageId);
    return r ? toMessage(r as Row) : undefined;
  }

  addMessage(input: { threadId: string; role: MessageRole; botId?: string | null; text: string; runId?: string | null }): Message {
    const message: Message = {
      id: id(),
      threadId: input.threadId,
      role: input.role,
      botId: input.botId ?? null,
      text: input.text,
      runId: input.runId ?? null,
      createdAt: now(),
    };
    this.db
      .prepare("insert into messages (id, thread_id, role, bot_id, text, run_id, created_at) values (?, ?, ?, ?, ?, ?, ?)")
      .run(message.id, message.threadId, message.role, message.botId, message.text, message.runId, message.createdAt);
    return message;
  }

  setMessageText(messageId: string, text: string): Message | undefined {
    this.db.prepare("update messages set text = ? where id = ?").run(text, messageId);
    return this.getMessage(messageId);
  }

  createRun(input: { botId: string; threadId: string; messageId?: string | null; routineId?: string | null }): Run {
    const run: Run = {
      id: id(),
      botId: input.botId,
      threadId: input.threadId,
      messageId: input.messageId ?? null,
      routineId: input.routineId ?? null,
      status: "queued",
      sessionId: null,
      error: null,
      inputTokens: null,
      outputTokens: null,
      costUsd: null,
      startedAt: now(),
      endedAt: null,
    };
    this.db
      .prepare("insert into runs (id, bot_id, thread_id, message_id, routine_id, status, started_at) values (?, ?, ?, ?, ?, ?, ?)")
      .run(run.id, run.botId, run.threadId, run.messageId, run.routineId, run.status, run.startedAt);
    return run;
  }

  getRun(runId: string): Run | undefined {
    const r = this.db.prepare("select * from runs where id = ?").get(runId);
    return r ? toRun(r as Row) : undefined;
  }

  listRuns(filter: { threadId?: string; botId?: string; limit?: number } = {}): Run[] {
    const where: string[] = [];
    const args: string[] = [];
    if (filter.threadId) {
      where.push("thread_id = ?");
      args.push(filter.threadId);
    }
    if (filter.botId) {
      where.push("bot_id = ?");
      args.push(filter.botId);
    }
    const sql = `select * from runs ${where.length ? `where ${where.join(" and ")}` : ""} order by started_at desc limit ${filter.limit ?? 50}`;
    return this.db.prepare(sql).all(...args).map((r) => toRun(r as Row));
  }

  updateRun(runId: string, patch: Partial<Omit<Run, "id">>): Run | undefined {
    const current = this.getRun(runId);
    if (!current) return undefined;
    const next = { ...current, ...patch };
    next.errorKind = next.error ? classifyFailure(next.error) : null;
    this.db
      .prepare(
        "update runs set status = ?, session_id = ?, error = ?, input_tokens = ?, output_tokens = ?, cost_usd = ?, ended_at = ?, message_id = ?, via_backup = ? where id = ?",
      )
      .run(
        next.status,
        next.sessionId,
        next.error,
        next.inputTokens,
        next.outputTokens,
        next.costUsd,
        next.endedAt,
        next.messageId,
        next.viaBackup ? 1 : 0,
        runId,
      );
    return next;
  }

  /** Records which engine a run used, so usage stays right after a bot switches provider or model. */
  setRunEngine(runId: string, provider: string, model: string | null): void {
    this.db.prepare("update runs set provider = ?, model = ? where id = ?").run(provider, model, runId);
  }

  failOrphanedRuns(): number {
    const result = this.db
      .prepare("update runs set status = 'failed', error = 'crewbase restarted while this run was active', ended_at = ? where status in ('queued', 'running')")
      .run(now());
    return Number(result.changes);
  }

  appendRunEvent(runId: string, seq: number, event: CrewEvent): void {
    this.db.prepare("insert into run_events (run_id, seq, event) values (?, ?, ?)").run(runId, seq, JSON.stringify(event));
  }

  listRunEvents(runId: string): CrewEvent[] {
    return this.db
      .prepare("select event from run_events where run_id = ? order by seq")
      .all(runId)
      .map((r) => JSON.parse((r as Row).event as string));
  }

  getSession(botId: string, threadId: string, provider: string): string | undefined {
    const r = this.db
      .prepare("select session_id from sessions where bot_id = ? and thread_id = ? and provider = ?")
      .get(botId, threadId, provider);
    return r ? ((r as Row).session_id as string) : undefined;
  }

  setSession(botId: string, threadId: string, provider: string, sessionId: string): void {
    this.db
      .prepare(
        "insert into sessions (bot_id, thread_id, provider, session_id, updated_at) values (?, ?, ?, ?, ?) on conflict(bot_id, thread_id, provider) do update set session_id = excluded.session_id, updated_at = excluded.updated_at",
      )
      .run(botId, threadId, provider, sessionId, now());
  }

  clearSession(botId: string, threadId: string): void {
    this.db.prepare("delete from sessions where bot_id = ? and thread_id = ?").run(botId, threadId);
  }

  listRoutines(): Routine[] {
    return this.db.prepare("select * from routines order by created_at").all().map((r) => toRoutine(r as Row));
  }

  getRoutine(routineId: string): Routine | undefined {
    const r = this.db.prepare("select * from routines where id = ?").get(routineId);
    return r ? toRoutine(r as Row) : undefined;
  }

  createRoutine(input: NewRoutine): Routine {
    const routine: Routine = { ...input, id: id(), createdAt: now(), lastRunAt: null };
    this.db
      .prepare(
        "insert into routines (id, bot_id, thread_id, name, schedule, prompt, enabled, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        routine.id,
        routine.botId,
        routine.threadId,
        routine.name,
        routine.schedule,
        routine.prompt,
        routine.enabled ? 1 : 0,
        routine.createdAt,
      );
    return routine;
  }

  updateRoutine(routineId: string, patch: Partial<Omit<Routine, "id" | "createdAt">>): Routine | undefined {
    const current = this.getRoutine(routineId);
    if (!current) return undefined;
    const next = { ...current, ...patch };
    this.db
      .prepare(
        "update routines set bot_id = ?, thread_id = ?, name = ?, schedule = ?, prompt = ?, enabled = ?, last_run_at = ? where id = ?",
      )
      .run(next.botId, next.threadId, next.name, next.schedule, next.prompt, next.enabled ? 1 : 0, next.lastRunAt, routineId);
    return next;
  }

  deleteRoutine(routineId: string): void {
    this.db.prepare("delete from routines where id = ?").run(routineId);
  }
}
