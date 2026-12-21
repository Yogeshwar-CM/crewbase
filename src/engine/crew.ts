import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { Bus } from "../core/bus.js";
import { Store, type NewBot } from "../core/db.js";
import { botHome, type Paths } from "../core/paths.js";
import type {
  ApprovalDecision,
  ApprovalRequest,
  Bot,
  BotEngine,
  Message,
  PermissionLevel,
  ProviderId,
  Run,
  Thread,
} from "../core/types.js";
import { getProvider } from "../providers/index.js";
import { engineLabel, isLimitError } from "./limits.js";
import { ensureMemory, memoryFile, readMemory } from "./memory.js";
import { buildSystemPrompt, buildUserPrompt, extractMentions } from "./prompt.js";
import { KeyedQueue } from "./queue.js";
import { DELTA_PROVIDERS } from "./runner.js";
import { parseSlashCommand, SkillLibrary, STARTER_SKILLS } from "./skills.js";
import { WarmSessionPool } from "./warm-pool.js";
import type { WarmPoolOptions, WarmRunHandle } from "./warm-types.js";
import { createThreadWorktree, removeThreadWorktree } from "./worktree.js";

export const HANDLE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const PROVIDER_IDS: ProviderId[] = ["claude", "codex", "gemini", "opencode", "mock"];
const PERMISSIONS: PermissionLevel[] = ["read-only", "workspace", "full"];

export interface CrewOptions {
  maxConcurrent?: number;
  runTimeoutMs?: number;
  /** Max bot-to-bot hand-offs triggered by one human message in a channel. */
  maxHops?: number;
  /** Configuration for long-lived warm CLI processes. */
  warm?: WarmPoolOptions;
  /** Whether interactive approval prompts are routed to listeners (false for headless CLI `ask`). */
  approvalsEnabled?: boolean;
  /** How long to wait for a human approval response before denying automatically. Default: 2 min. */
  approvalTimeoutMs?: number;
}

export interface BotInput {
  handle: string;
  name?: string;
  emoji?: string;
  job: string;
  provider: ProviderId;
  model?: string | null;
  permission?: PermissionLevel;
  workspace?: string | null;
  skills?: string[];
  /** A second CLI/model to answer with when the main one hits a usage or rate limit. */
  backup?: { provider: ProviderId; model?: string | null } | null;
}

export class UserError extends Error {
  status = 400;
}

/** A bot's folder: "~" expands to the home folder, and the result must be absolute. */
export function workspacePath(raw: string): string {
  const trimmed = raw.trim();
  const expanded =
    trimmed === "~" ? homedir() : /^~[\\/]/.test(trimmed) ? join(homedir(), trimmed.slice(2)) : trimmed;
  if (!isAbsolute(expanded)) {
    throw new UserError(`Use a full folder path, like ${join(homedir(), "code", "my-app")} or ~/code/my-app.`);
  }
  return resolve(expanded);
}

export class NotFound extends Error {
  status = 404;
}

interface Trigger {
  thread: Thread;
  bot: Bot;
  text: string;
  author: string;
  hops: number;
  routineId?: string;
  triggerMessageId?: string;
  /** Set when this turn runs on the bot's backup engine. */
  engine?: BotEngine;
}

interface PendingApproval {
  request: ApprovalRequest;
  resolve: (decision: ApprovalDecision) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class Crew {
  readonly store: Store;
  readonly bus = new Bus();
  readonly skills: SkillLibrary;
  readonly warm: WarmSessionPool;
  private queue: KeyedQueue;
  private active = new Map<string, WarmRunHandle>();
  private activeSeq = new Map<string, () => number>();
  private pendingApprovals = new Map<string, PendingApproval>();
  private opts: {
    maxConcurrent: number;
    runTimeoutMs: number;
    maxHops: number;
    approvalsEnabled: boolean;
    approvalTimeoutMs: number;
  };

  constructor(
    readonly paths: Paths,
    options: CrewOptions = {},
  ) {
    this.opts = {
      maxConcurrent: options.maxConcurrent ?? 4,
      runTimeoutMs: options.runTimeoutMs ?? 30 * 60_000,
      maxHops: options.maxHops ?? 4,
      approvalsEnabled: options.approvalsEnabled ?? true,
      approvalTimeoutMs: options.approvalTimeoutMs ?? 120_000,
    };
    this.store = new Store(paths.db);
    this.skills = new SkillLibrary(paths.skills);
    this.queue = new KeyedQueue(this.opts.maxConcurrent);
    this.warm = new WarmSessionPool(options.warm);
    if (this.skills.list().length === 0) for (const s of STARTER_SKILLS) this.skills.save(s);
  }

  close(): void {
    for (const id of [...this.pendingApprovals.keys()]) this.settleApproval(id, "denied");
    for (const handle of this.active.values()) handle.cancel();
    this.warm.closeAll();
    this.store.close();
  }

  // ---- bots -------------------------------------------------------------

  private validateBot(input: Partial<BotInput>, partial: boolean): void {
    if (!partial || input.handle !== undefined) {
      if (!input.handle || !HANDLE.test(input.handle)) {
        throw new UserError("Handle must be lowercase letters, digits or dashes (max 32), e.g. `scout`.");
      }
    }
    if (!partial || input.job !== undefined) {
      if (!input.job?.trim()) throw new UserError("Give the bot a job, e.g. `Watches my GitHub repos and reports regressions`.");
    }
    if (input.provider !== undefined && !PROVIDER_IDS.includes(input.provider)) {
      throw new UserError(`Provider must be one of ${PROVIDER_IDS.join(", ")}.`);
    }
    if (!partial && !input.provider) throw new UserError("Pick a provider: claude, codex, gemini or opencode.");
    if (input.permission !== undefined && !PERMISSIONS.includes(input.permission)) {
      throw new UserError(`Permission must be one of ${PERMISSIONS.join(", ")}.`);
    }
    if (input.backup !== undefined && input.backup !== null) {
      if (typeof input.backup !== "object" || (input.backup.model != null && typeof input.backup.model !== "string")) {
        throw new UserError('backup must look like { "provider": "codex", "model": "gpt-5" } or null.');
      }
      if (!PROVIDER_IDS.includes(input.backup.provider)) {
        throw new UserError(`The backup provider must be one of ${PROVIDER_IDS.join(", ")}.`);
      }
    }
  }

  private normalizeBackup(
    backup: BotInput["backup"],
    main: { provider: ProviderId; model: string | null },
  ): BotEngine | null {
    if (!backup) return null;
    const engine: BotEngine = { provider: backup.provider, model: backup.model?.trim() || null };
    if (engine.provider === main.provider && engine.model === main.model) {
      throw new UserError("The backup has to differ from the bot's main provider or model.");
    }
    return engine;
  }

  createBot(input: BotInput): Bot {
    this.validateBot(input, false);
    const handle = input.handle.toLowerCase();
    if (this.store.getBotByHandle(handle)) throw new UserError(`A bot called @${handle} already exists.`);
    const home = botHome(this.paths, handle);
    const workspace = input.workspace?.trim() ? workspacePath(input.workspace) : join(home, "workspace");
    mkdirSync(workspace, { recursive: true });
    const name = input.name?.trim() || handle.charAt(0).toUpperCase() + handle.slice(1);
    ensureMemory(home, name);
    const bot = this.store.createBot({
      handle,
      name,
      emoji: input.emoji?.trim() || "terminal",
      job: input.job.trim(),
      provider: input.provider,
      model: input.model?.trim() || null,
      permission: input.permission ?? "workspace",
      workspace,
      skills: input.skills ?? this.skills.list().map((s) => s.name),
      backup: this.normalizeBackup(input.backup, { provider: input.provider, model: input.model?.trim() || null }),
    });
    const dm = this.store.createThread("dm", bot.handle, [bot.id]);
    this.bus.emit({ type: "bot.updated", bot });
    this.bus.emit({ type: "thread.updated", thread: dm });
    return bot;
  }

  updateBot(botId: string, patch: Partial<BotInput>): Bot {
    const current = this.requireBot(botId);
    this.validateBot(patch, true);
    if (patch.handle && patch.handle !== current.handle) {
      throw new UserError("Handles can't change after creation (the memory folder is keyed by it). Create a new bot instead.");
    }
    const next: Partial<NewBot> = {};
    if (patch.name !== undefined) next.name = patch.name.trim() || current.name;
    if (patch.emoji !== undefined) next.emoji = patch.emoji.trim() || current.emoji;
    if (patch.job !== undefined) next.job = patch.job.trim();
    if (patch.provider !== undefined) next.provider = patch.provider;
    if (patch.model !== undefined) next.model = patch.model?.trim() || null;
    if (patch.permission !== undefined) next.permission = patch.permission;
    if (patch.skills !== undefined) next.skills = patch.skills;
    if (patch.backup !== undefined || patch.provider !== undefined || patch.model !== undefined) {
      const main = { provider: next.provider ?? current.provider, model: next.model !== undefined ? next.model : current.model };
      const backup = patch.backup !== undefined ? patch.backup : current.backup;
      next.backup = this.normalizeBackup(backup, main);
    }
    if (patch.workspace !== undefined && patch.workspace?.trim()) {
      const ws = workspacePath(patch.workspace);
      mkdirSync(ws, { recursive: true });
      next.workspace = ws;
    }
    const bot = this.store.updateBot(botId, next)!;
    if (
      patch.provider !== undefined ||
      patch.model !== undefined ||
      patch.permission !== undefined ||
      patch.workspace !== undefined
    ) {
      this.warm.closeByBot(botId, { idleOnly: true });
    }
    this.bus.emit({ type: "bot.updated", bot });
    return bot;
  }

  deleteBot(botId: string): void {
    this.requireBot(botId);
    this.warm.closeByBot(botId);
    for (const t of this.store.listThreads()) {
      if (t.kind === "dm" && t.botIds.length === 1 && t.botIds[0] === botId) this.store.deleteThread(t.id);
    }
    for (const t of this.store.listThreads()) {
      if (t.botIds.includes(botId)) this.store.updateThread(t.id, { botIds: t.botIds.filter((b) => b !== botId) });
    }
    this.store.deleteBot(botId);
  }

  requireBot(botId: string): Bot {
    const bot = this.store.getBot(botId) ?? this.store.getBotByHandle(botId);
    if (!bot) throw new NotFound(`No bot ${botId}`);
    return bot;
  }

  memoryPath(bot: Bot): string {
    return memoryFile(botHome(this.paths, bot.handle));
  }

  // ---- threads ----------------------------------------------------------

  /** Starts another DM session with a bot (optionally in an isolated git worktree, off by default). */
  createSession(botId: string, name?: string, opts?: { worktree?: boolean }): Thread {
    const bot = this.requireBot(botId);
    const title = (name ?? "").trim().slice(0, 80) || "New session";
    const threadId = randomUUID();
    let worktreePath: string | null = null;
    let worktreeBranch: string | null = null;
    if (opts?.worktree) {
      const wt = createThreadWorktree(bot.workspace, join(this.paths.home, "worktrees"), threadId, title);
      worktreePath = wt.path;
      worktreeBranch = wt.branch;
    }
    const thread = this.store.createThread("dm", title, [bot.id], {
      id: threadId,
      worktreePath,
      worktreeBranch,
    });
    this.bus.emit({ type: "thread.updated", thread });
    return thread;
  }

  createChannel(name: string, botIds: string[]): Thread {
    const clean = name.trim().replace(/^#/, "").toLowerCase().replace(/\s+/g, "-");
    if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(clean)) throw new UserError("Channel names use lowercase letters, digits and dashes.");
    const ids = botIds.map((b) => this.requireBot(b).id);
    if (ids.length === 0) throw new UserError("Add at least one bot to the channel.");
    const thread = this.store.createThread("channel", clean, [...new Set(ids)]);
    this.bus.emit({ type: "thread.updated", thread });
    return thread;
  }

  requireThread(threadId: string): Thread {
    const t = this.store.getThread(threadId);
    if (!t) throw new NotFound(`No thread ${threadId}`);
    return t;
  }

  deleteThread(threadId: string): { worktreeKept?: string } {
    const thread = this.store.getThread(threadId);
    this.warm.closeByThread(threadId);
    let worktreeKept: string | undefined;
    if (thread?.worktreePath && thread.worktreeBranch) {
      const bot = thread.botIds[0] ? this.store.getBot(thread.botIds[0]) : undefined;
      const res = removeThreadWorktree(bot?.workspace ?? thread.worktreePath, thread.worktreePath, thread.worktreeBranch);
      if (!res.removed) worktreeKept = res.keptReason;
    }
    this.store.deleteThread(threadId);
    return worktreeKept ? { worktreeKept } : {};
  }

  resetThread(threadId: string): void {
    const thread = this.requireThread(threadId);
    this.warm.closeByThread(threadId);
    for (const botId of thread.botIds) this.store.clearSession(botId, threadId);
    const msg = this.store.addMessage({ threadId, role: "system", text: "Context reset. Bots start a fresh session from here (memory is kept)." });
    this.bus.emit({ type: "message.created", message: msg });
  }

  // ---- messages & runs --------------------------------------------------

  /** Posts a user message and triggers the right bots. Returns the runs started. */
  postUserMessage(threadId: string, text: string): { message: Message; runs: Promise<Run>[] } {
    const thread = this.requireThread(threadId);
    if (!text.trim()) throw new UserError("Message is empty.");
    const message = this.store.addMessage({ threadId, role: "user", text });
    this.bus.emit({ type: "message.created", message });
    const members = thread.botIds.map((id) => this.store.getBot(id)).filter((b): b is Bot => Boolean(b));
    let targets: Bot[];
    if (thread.kind === "dm") targets = members.slice(0, 1);
    else {
      targets = extractMentions(text, members);
      if (targets.length === 0 && members.length) targets = [members[0]];
    }
    const runs = targets.map((bot) =>
      this.trigger({ thread, bot, text, author: "user", hops: 0, triggerMessageId: message.id }),
    );
    return { message, runs };
  }

  /** Runs a bot once, outside the chat flow (CLI `ask`, routines). */
  runRoutine(routineId: string): Promise<Run> {
    return this.startRoutine(routineId).done;
  }

  private startRoutine(routineId: string): { run: Run; done: Promise<Run> } {
    const routine = this.store.getRoutine(routineId);
    if (!routine) throw new NotFound(`No routine ${routineId}`);
    const bot = this.requireBot(routine.botId);
    const thread = this.store.getThread(routine.threadId) ?? this.store.findDm(bot.id);
    if (!thread) throw new NotFound("The routine's thread was deleted.");
    const notice = this.store.addMessage({ threadId: thread.id, role: "system", text: `⏰ Routine “${routine.name}” started for @${bot.handle}` });
    this.bus.emit({ type: "message.created", message: notice });
    const updated = this.store.updateRoutine(routine.id, { lastRunAt: new Date().toISOString() })!;
    this.bus.emit({ type: "routine.updated", routine: updated });
    return this.startTrigger({ thread, bot, text: routine.prompt, author: `routine “${routine.name}”`, hops: 0, routineId: routine.id });
  }

  /**
   * Runs a finished turn again with the same request: the routine's prompt, or the message the
   * run answered. Returns the new run as soon as it's queued.
   */
  retryRun(runId: string): { run: Run; done: Promise<Run> } {
    const old = this.store.getRun(runId);
    if (!old) throw new NotFound("No such run");
    if (old.status === "queued" || old.status === "running") throw new UserError("That run is still going.");
    if (old.routineId && this.store.getRoutine(old.routineId)) return this.startRoutine(old.routineId);
    const thread = this.requireThread(old.threadId);
    const bot = this.requireBot(old.botId);
    const messages = this.store.listMessages(thread.id, 200);
    const replyAt = old.messageId ? messages.findIndex((m) => m.id === old.messageId) : -1;
    const before = replyAt >= 0 ? messages.slice(0, replyAt) : messages;
    // The request is the latest message before the reply that this bot didn't write itself.
    const request = [...before].reverse().find((m) => m.role !== "system" && m.botId !== bot.id && m.text.trim());
    if (!request) throw new UserError("I couldn't find the message this run was answering.");
    const author = request.role === "user" ? "user" : `@${this.store.getBot(request.botId ?? "")?.handle ?? "bot"}`;
    return this.startTrigger({ thread, bot, text: request.text, author, hops: 0, triggerMessageId: request.id });
  }

  cancelRun(runId: string): boolean {
    this.denyRunApprovals(runId);
    const handle = this.active.get(runId);
    if (handle) {
      handle.cancel();
      return true;
    }
    const run = this.store.getRun(runId);
    if (run && run.status === "queued") {
      const updated = this.store.updateRun(runId, { status: "cancelled", endedAt: new Date().toISOString() })!;
      this.bus.emit({ type: "run.updated", run: updated });
      return true;
    }
    return false;
  }

  canSteerRun(runId: string): boolean {
    const handle = this.active.get(runId);
    return Boolean(handle && handle.canSteer && handle.steer);
  }

  /**
   * Sends a steering message into a currently running turn where the CLI supports it
   * (e.g. Codex `turn/steer`, warm mock). Records the user message and emits a `steered` event.
   */
  async steerRun(runId: string, text: string): Promise<{ steered: boolean; message?: Message }> {
    const trimmed = text.trim();
    if (!trimmed) throw new UserError("Message is empty.");
    const run = this.store.getRun(runId);
    if (!run) throw new NotFound("No such run");
    const handle = this.active.get(runId);
    if (!handle || !handle.canSteer || !handle.steer) {
      return { steered: false };
    }
    const ok = await handle.steer(trimmed);
    if (!ok) return { steered: false };

    const message = this.store.addMessage({ threadId: run.threadId, role: "user", text: trimmed });
    this.bus.emit({ type: "message.created", message });
    const nextSeq = this.activeSeq.get(runId);
    const ev = { type: "steered" as const, text: trimmed };
    if (nextSeq) {
      try {
        this.store.appendRunEvent(runId, nextSeq(), ev);
      } catch {
        // ignore if run closed concurrently
      }
    }
    this.bus.emit({ type: "run.event", runId, event: ev });
    return { steered: true, message };
  }

  listApprovals(threadId?: string): ApprovalRequest[] {
    const list: ApprovalRequest[] = [];
    for (const p of this.pendingApprovals.values()) {
      if (!threadId || p.request.threadId === threadId) list.push(p.request);
    }
    return list;
  }

  resolveApproval(approvalId: string, decision: ApprovalDecision): ApprovalRequest {
    if (decision !== "allow" && decision !== "deny") {
      throw new UserError('decision must be "allow" or "deny"');
    }
    const resolved = this.settleApproval(approvalId, decision === "allow" ? "allowed" : "denied");
    if (!resolved) throw new NotFound("No pending approval with that id");
    return resolved;
  }

  private requestApproval(
    runId: string,
    threadId: string,
    botId: string,
    req: { tool: string; summary: string; note?: string | null; input: unknown },
  ): Promise<ApprovalDecision> {
    if (!this.opts.approvalsEnabled) return Promise.resolve("deny");
    const approvalId = randomUUID();
    const request: ApprovalRequest = {
      id: approvalId,
      runId,
      threadId,
      botId,
      tool: req.tool,
      summary: req.summary,
      note: req.note ?? null,
      input: req.input,
      status: "pending",
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + this.opts.approvalTimeoutMs).toISOString(),
      resolvedAt: null,
    };
    return new Promise<ApprovalDecision>((resolve) => {
      const timer = setTimeout(() => {
        this.settleApproval(approvalId, "expired");
      }, this.opts.approvalTimeoutMs);
      timer.unref();
      this.pendingApprovals.set(approvalId, { request, resolve, timer });
      this.bus.emit({ type: "approval.updated", approval: request });
    });
  }

  private settleApproval(approvalId: string, status: "allowed" | "denied" | "expired"): ApprovalRequest | null {
    const entry = this.pendingApprovals.get(approvalId);
    if (!entry) return null;
    this.pendingApprovals.delete(approvalId);
    clearTimeout(entry.timer);
    const updated: ApprovalRequest = {
      ...entry.request,
      status,
      resolvedAt: new Date().toISOString(),
    };
    this.bus.emit({ type: "approval.updated", approval: updated });
    entry.resolve(status === "allowed" ? "allow" : "deny");
    return updated;
  }

  private denyRunApprovals(runId: string): void {
    for (const [id, entry] of [...this.pendingApprovals.entries()]) {
      if (entry.request.runId === runId) this.settleApproval(id, "denied");
    }
  }

  private trigger(t: Trigger): Promise<Run> {
    return this.startTrigger(t).done;
  }

  private startTrigger(t: Trigger): { run: Run; done: Promise<Run> } {
    const run = this.store.createRun({ botId: t.bot.id, threadId: t.thread.id, routineId: t.routineId ?? null });
    this.bus.emit({ type: "run.updated", run });
    const done = this.queue.push(`${t.bot.id}:${t.thread.id}`, () => this.execute(run, t).catch((e) => this.failRun(run, e)));
    return { run, done };
  }

  /** Records a run that crashed before or after the CLI ran (e.g. its thread was deleted while queued). */
  private failRun(run: Run, e: unknown): Run {
    this.active.delete(run.id);
    try {
      const failed = this.store.updateRun(run.id, {
        status: "failed",
        error: e instanceof Error ? e.message : String(e),
        endedAt: new Date().toISOString(),
      });
      if (failed) this.bus.emit({ type: "run.updated", run: failed });
      return failed ?? run;
    } catch {
      return run;
    }
  }

  private async execute(queued: Run, t: Trigger): Promise<Run> {
    const latest = this.store.getRun(queued.id);
    if (!latest || latest.status === "cancelled") return latest ?? queued;
    const bot = this.store.getBot(t.bot.id) ?? t.bot;
    const thread = this.store.getThread(t.thread.id);
    if (!thread) throw new Error("The thread was deleted before this run started.");
    if (thread.worktreePath && !existsSync(thread.worktreePath)) {
      // Never fall back to the main workspace: the user asked for this session to stay out of it.
      throw new Error("This session's isolated copy no longer exists. Start a new session to continue.");
    }
    const engine: BotEngine = t.engine ?? { provider: bot.provider, model: bot.model };
    const provider = getProvider(engine.provider);
    const sessionId = this.store.getSession(bot.id, thread.id, engine.provider) ?? null;
    const home = botHome(this.paths, bot.handle);
    const crew = this.store.listBots();
    const members = thread.kind === "channel" ? crew.filter((b) => thread.botIds.includes(b.id)) : crew;

    let history = this.store.listMessages(thread.id, 60);
    if (thread.kind === "dm" && t.triggerMessageId) {
      // In a DM only what came before this message is context; later ones get their own turn.
      const at = history.findIndex((m) => m.id === t.triggerMessageId);
      if (at >= 0) history = history.slice(0, at);
    }
    history = history.filter((m) => m.id !== t.triggerMessageId);
    // "Since you last spoke" counts only real replies from this same engine: a failed turn's empty
    // reply doesn't count, and the main engine and its backup each catch up on what the other said.
    const backupRuns = new Set(
      this.store
        .listRuns({ threadId: thread.id, botId: bot.id, limit: 200 })
        .filter((r) => r.viaBackup)
        .map((r) => r.id),
    );
    const onBackup = Boolean(t.engine);
    let lastOwn = -1;
    for (let i = history.length - 1; i >= 0; i--) {
      const m = history[i];
      if (m.botId === bot.id && m.role === "bot" && m.text.trim() && Boolean(m.runId && backupRuns.has(m.runId)) === onBackup) {
        lastOwn = i;
        break;
      }
    }
    const isOtherEngine = (m: { botId: string | null; role: string; text: string; runId: string | null }) =>
      m.botId === bot.id && m.role === "bot" && Boolean(m.text.trim()) && Boolean(m.runId && backupRuns.has(m.runId)) !== onBackup;
    const since = history.slice(lastOwn + 1);
    // A DM's own history is already in the engine's session, so only catch it up when the other
    // engine answered in between. A turn that just failed isn't a reason to repeat the chat.
    const transcript =
      thread.kind === "dm" && !since.some(isOtherEngine)
        ? []
        : since.filter((m) => m.role !== "system" && m.text.trim());

    const slash = parseSlashCommand(t.text);
    const skill = slash ? this.skills.get(slash.name) : undefined;
    const ctx = {
      bot,
      thread,
      crew: members,
      memory: readMemory(home),
      memoryPath: this.memoryPath(bot),
      skills: this.skills.list(),
      transcript,
      trigger: { text: t.text, author: t.author },
      invokedSkill: skill && slash ? { skill, args: slash.args } : undefined,
      resumed: Boolean(sessionId),
    };

    const reply = this.store.addMessage({ threadId: thread.id, role: "bot", botId: bot.id, text: "", runId: queued.id });
    this.bus.emit({ type: "message.created", message: reply });
    let run = this.store.updateRun(queued.id, { status: "running", messageId: reply.id, sessionId })!;
    this.store.setRunEngine(queued.id, engine.provider, engine.model ?? null);
    this.bus.emit({ type: "run.updated", run });

    let seq = 0;
    let lastFlush = 0;
    let liveText = "";
    const flush = (force = false) => {
      const nowMs = Date.now();
      if (!force && nowMs - lastFlush < 200) return;
      lastFlush = nowMs;
      const m = this.store.setMessageText(reply.id, liveText);
      if (m) this.bus.emit({ type: "message.updated", message: m });
    };

    let didWork = false;
    const handle = this.warm.run(
      // The backup gets its own warm process, so the main one survives for the next turn.
      // Keyed `<bot>:backup:<thread>` so closing by bot or by thread still finds it.
      t.engine ? `${bot.id}:backup:${thread.id}` : `${bot.id}:${thread.id}`,
      provider,
      {
        prompt: buildUserPrompt(ctx),
        systemPrompt: buildSystemPrompt(ctx),
        cwd: thread.worktreePath ?? bot.workspace,
        model: engine.model,
        permission: bot.permission,
        sessionId,
        extraDirs: [home],
      },
      {
        timeoutMs: this.opts.runTimeoutMs,
        onFallback: () => {
          liveText = "";
        },
        onApproval:
          this.opts.approvalsEnabled && bot.permission === "workspace"
            ? (req) => this.requestApproval(queued.id, thread.id, bot.id, req)
            : undefined,
        onEvent: (event) => {
          if (event.type === "done") return;
          this.store.appendRunEvent(queued.id, seq++, event);
          this.bus.emit({ type: "run.event", runId: queued.id, event });
          if (event.type === "session") this.store.setSession(bot.id, thread.id, engine.provider, event.sessionId);
          if (event.type === "tool") didWork = true;
          if (event.type === "text") {
            const isDelta = event.delta ?? DELTA_PROVIDERS.has(provider.id);
            liveText = isDelta ? liveText + event.text : liveText ? `${liveText}\n\n${event.text}` : event.text;
            flush();
          }
        },
      },
    );
    this.active.set(queued.id, handle);
    this.activeSeq.set(queued.id, () => seq++);
    if (handle.canSteer) {
      this.bus.emit({ type: "run.updated", run: { ...run, canSteer: true } });
    }
    const result = await handle.done;
    this.active.delete(queued.id);
    this.activeSeq.delete(queued.id);
    this.denyRunApprovals(queued.id);

    if (result.ok && !result.text && sessionId) {
      // A stale resume id can make some CLIs exit cleanly with nothing; retry fresh next time.
      this.store.clearSession(bot.id, thread.id);
    }
    if (!result.ok && sessionId && result.error && !isLimitError(result.error) && /session|resume|conversation/i.test(result.error)) {
      this.store.clearSession(bot.id, thread.id);
    }

    liveText = result.text || (result.cancelled ? "_Stopped._" : result.error ? "" : "_(no reply)_");
    flush(true);
    run = this.store.updateRun(queued.id, {
      status: result.cancelled ? "cancelled" : result.ok ? "succeeded" : "failed",
      sessionId: result.sessionId,
      error: result.error,
      inputTokens: result.usage.inputTokens ?? null,
      outputTokens: result.usage.outputTokens ?? null,
      costUsd: result.usage.costUsd ?? null,
      endedAt: new Date().toISOString(),
    })!;
    this.bus.emit({ type: "run.updated", run });

    if (!result.ok && !result.cancelled && !t.engine && bot.backup && isLimitError(result.error)) {
      if (didWork) {
        // It may have edited files or run commands already; replaying the prompt could do that twice.
        this.note(
          thread.id,
          `${engineLabel(engine)} hit a limit after @${bot.handle} had started working, so I didn't rerun it on the backup. Ask again to continue on ${engineLabel(bot.backup)}.`,
        );
        return run;
      }
      this.note(thread.id, `↪ ${engineLabel(engine)} hit a limit, so @${bot.handle} is answering on its backup, ${engineLabel(bot.backup)}.`);
      const created = this.store.createRun({ botId: bot.id, threadId: thread.id, routineId: t.routineId ?? null });
      const retry = this.store.updateRun(created.id, { viaBackup: true }) ?? created;
      this.bus.emit({ type: "run.updated", run: retry });
      return this.execute(retry, { ...t, engine: bot.backup }).catch((e) => this.failRun(retry, e));
    }

    if (result.ok && thread.kind === "channel" && result.text && t.hops < this.opts.maxHops) {
      const busy = new Set(
        this.store
          .listRuns({ threadId: thread.id, limit: 100 })
          .filter((r) => r.status === "queued" || r.status === "running")
          .map((r) => r.botId),
      );
      const nextBots = extractMentions(result.text, members).filter((b) => b.id !== bot.id && !busy.has(b.id));
      for (const next of nextBots) {
        void this.trigger({ thread, bot: next, text: result.text, author: `@${bot.handle}`, hops: t.hops + 1, triggerMessageId: reply.id });
      }
    }
    return run;
  }

  private note(threadId: string, text: string): void {
    const message = this.store.addMessage({ threadId, role: "system", text });
    this.bus.emit({ type: "message.created", message });
  }

  /** Waits for every run in a list (CLI helper). */
  async settle(runs: Promise<Run>[]): Promise<Run[]> {
    return Promise.all(runs);
  }
}
