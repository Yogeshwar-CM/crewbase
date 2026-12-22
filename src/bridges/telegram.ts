import type { ApprovalRequest, Bot, BusEvent, Run, Thread } from "../core/types.js";
import type { Crew } from "../engine/crew.js";

/**
 * Telegram bridge: talk to your crew from your phone.
 *
 * It long-polls the Telegram Bot API from your machine, so it needs no public URL,
 * tunnel or cloud. Only Telegram user ids on the allowlist are answered, only in
 * private chats, and every reply a bot writes in a linked thread is sent back to the
 * chat, including routine results. Pending tool approvals show up with
 * "Allow once" / "Deny" buttons.
 */

export type TelegramApi = <T = unknown>(method: string, params?: Record<string, unknown>, signal?: AbortSignal) => Promise<T>;

export class TelegramError extends Error {
  constructor(
    readonly method: string,
    readonly code: number,
    description: string,
  ) {
    super(`Telegram ${method} failed (${code}): ${description}`);
  }
}

/** Minimal Bot API client. The token is only used in the request URL and never appears in errors. */
export function createTelegramApi(token: string, fetchImpl: typeof fetch = fetch): TelegramApi {
  const base = `https://api.telegram.org/bot${token}/`;
  return async <T>(method: string, params: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> => {
    const res = await fetchImpl(base + method, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(params),
      signal,
    });
    let body: { ok?: boolean; result?: T; description?: string; error_code?: number } | undefined;
    try {
      body = (await res.json()) as typeof body;
    } catch {
      throw new TelegramError(method, res.status, `HTTP ${res.status}`);
    }
    if (!body?.ok) throw new TelegramError(method, body?.error_code ?? res.status, body?.description ?? `HTTP ${res.status}`);
    return body.result as T;
  };
}

export interface TgUser {
  id: number;
  first_name?: string;
  username?: string;
}

export interface TgChat {
  id: number;
  type: string;
}

export interface TgMessage {
  message_id: number;
  date: number;
  chat: TgChat;
  from?: TgUser;
  text?: string;
}

export interface TgCallbackQuery {
  id: string;
  from: TgUser;
  data?: string;
  message?: TgMessage;
}

export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
}

/** Telegram rejects messages over 4096 characters; split on line breaks where possible. */
export function chunkText(text: string, size = 4000): string[] {
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > size) {
    let cut = rest.lastIndexOf("\n", size);
    if (cut < size / 2) cut = size;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, "");
  }
  if (rest.length || chunks.length === 0) chunks.push(rest);
  return chunks;
}

export interface TelegramBridgeOptions {
  api: TelegramApi;
  /** Telegram user ids that may talk to the crew. Empty means nobody can, yet. */
  allowedUserIds: number[];
  /** Saved chat id -> thread id links. */
  links?: Record<string, string>;
  onLinksChanged?: (links: Record<string, string>) => void;
  /** Long-poll timeout in seconds (Telegram holds the request open this long). */
  pollTimeoutSec?: number;
  retryDelayMs?: number;
  /** Messages older than this when they arrive are skipped, so a backlog never runs stale commands. */
  maxMessageAgeSec?: number;
  log?: (message: string) => void;
}

const BRIDGE_COMMANDS = new Set(["start", "help", "bots", "use", "stop", "where"]);
const COMMAND = /^\/([a-z]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i;
const MENTION = /^@([a-z0-9][a-z0-9-]{0,31})(?:\s+([\s\S]*))?$/i;
const APPROVAL_DATA = /^ap:([0-9a-f-]{8,64}):(allow|deny)$/;
const TERMINAL = new Set<Run["status"]>(["succeeded", "failed", "cancelled"]);

const HELP = [
  "You're talking to your crewbase crew.",
  "",
  "Just type to message the bot (or channel) this chat is linked to.",
  "@handle message  switch to that bot and send it the message",
  "/bots  list your bots and channels",
  "/use handle  or  /use #channel  link this chat to a bot or channel",
  "/where  show what this chat is linked to",
  "/stop  stop what's running in the linked thread",
  "",
  "Skill commands like /daily-brief are passed to the bot as usual.",
].join("\n");

export class TelegramBridge {
  private links: Map<string, string>;
  private allowed: Set<number>;
  private offset = 0;
  private running = false;
  private abort: AbortController | null = null;
  private loop: Promise<void> | null = null;
  private unsubscribe: (() => void) | null = null;
  private warned = new Set<number>();
  private conflictLogged = false;
  private reported = new Set<string>();
  private approvalMessages = new Map<string, { chatId: number; messageId: number; text: string }[]>();
  /** Approvals whose prompt is still being sent, and how they ended if they ended meanwhile. */
  private approvalsInFlight = new Map<string, ApprovalRequest | null>();
  private startedAt = 0;
  private readonly pollTimeoutSec: number;
  private readonly retryDelayMs: number;
  private readonly maxMessageAgeSec: number;

  constructor(
    private crew: Crew,
    private opts: TelegramBridgeOptions,
  ) {
    this.allowed = new Set(opts.allowedUserIds);
    // A private chat's id is the user's id: drop links of anyone no longer on the allowlist.
    const links = Object.entries(opts.links ?? {});
    this.links = new Map(links.filter(([chat]) => this.allowed.has(Number(chat))));
    if (this.links.size !== links.length) this.saveLinks();
    this.pollTimeoutSec = opts.pollTimeoutSec ?? 25;
    this.retryDelayMs = opts.retryDelayMs ?? 3000;
    this.maxMessageAgeSec = opts.maxMessageAgeSec ?? 600;
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Starts listening to the crew's events and long-polling Telegram. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.startedAt = Math.floor(Date.now() / 1000);
    this.abort = new AbortController();
    this.attach();
    this.loop = this.pollLoop();
  }

  async stop(): Promise<void> {
    this.running = false;
    this.abort?.abort();
    this.unsubscribe?.();
    this.unsubscribe = null;
    await this.loop?.catch(() => undefined);
    this.loop = null;
  }

  /** Starts only the event side (tests and callers that feed updates themselves). */
  attach(): void {
    if (this.unsubscribe) return;
    this.startedAt = Math.floor(Date.now() / 1000);
    this.unsubscribe = this.crew.bus.on((event) => {
      this.onBusEvent(event).catch((e) => this.log(`Telegram send failed: ${errorText(e)}`));
    });
  }

  private log(message: string): void {
    (this.opts.log ?? ((m: string) => console.error(`  [telegram] ${m}`)))(message);
  }

  private async pollLoop(): Promise<void> {
    while (this.running) {
      try {
        const updates = await this.opts.api<TgUpdate[]>(
          "getUpdates",
          { offset: this.offset, timeout: this.pollTimeoutSec, allowed_updates: ["message", "callback_query"] },
          this.abort?.signal,
        );
        this.conflictLogged = false;
        for (const update of updates ?? []) {
          this.offset = Math.max(this.offset, update.update_id + 1);
          await this.handleUpdate(update).catch((e) => this.log(`Couldn't handle a Telegram update: ${errorText(e)}`));
        }
      } catch (e) {
        if (!this.running) break;
        if (e instanceof TelegramError && e.code === 401) {
          this.log("Telegram rejected the bot token. Run `crewbase telegram setup <token>` again. The bridge is off.");
          this.running = false;
          break;
        }
        if (e instanceof TelegramError && e.code === 409) {
          if (!this.conflictLogged) {
            this.conflictLogged = true;
            this.log("Another program is reading this Telegram bot's messages. Stop it, or use a separate bot for crewbase.");
          }
        } else {
          this.log(`Telegram poll failed: ${errorText(e)}. Retrying.`);
        }
        await sleep(this.retryDelayMs, this.abort?.signal);
      }
    }
  }

  async handleUpdate(update: TgUpdate): Promise<void> {
    if (update.callback_query) return this.handleCallback(update.callback_query);
    if (update.message) return this.handleMessage(update.message);
  }

  // ---- inbound ------------------------------------------------------------

  private async handleMessage(msg: TgMessage): Promise<void> {
    if (!msg.from || msg.chat.type !== "private") return;
    if (msg.date < Math.floor(Date.now() / 1000) - this.maxMessageAgeSec) {
      this.log(`Skipped a Telegram message from ${new Date(msg.date * 1000).toISOString()} (sent while crewbase was off).`);
      return;
    }
    const chatId = msg.chat.id;
    if (!this.allowed.has(msg.from.id)) {
      if (!this.warned.has(msg.from.id)) {
        if (this.warned.size >= 1000) this.warned.clear();
        this.warned.add(msg.from.id);
        this.log(`Ignored a message from Telegram user ${msg.from.id}, who isn't on the allowlist.`);
        await this.send(
          chatId,
          `This crewbase isn't paired with you yet.\n\nOn the computer running crewbase, run:\ncrewbase telegram allow ${msg.from.id}\n\nThen message me again.`,
        );
      }
      return;
    }
    const text = msg.text?.trim();
    if (!text) {
      await this.send(chatId, "I can only read text messages for now.");
      return;
    }

    const command = COMMAND.exec(text);
    if (command && BRIDGE_COMMANDS.has(command[1].toLowerCase())) {
      return this.runCommand(chatId, command[1].toLowerCase(), (command[2] ?? "").trim());
    }

    const mention = MENTION.exec(text);
    if (mention) {
      const bot = this.crew.store.getBotByHandle(mention[1].toLowerCase());
      const current = this.linkedThread(chatId);
      // In a channel, @mentions are for the channel's own routing; elsewhere they switch bots.
      if (bot && current?.kind !== "channel") {
        const dm = this.crew.store.findDm(bot.id);
        if (dm) {
          if (current?.id !== dm.id) {
            this.link(chatId, dm.id);
            await this.send(chatId, `Now talking to ${this.label(dm)}.`);
          }
          const rest = (mention[2] ?? "").trim();
          if (rest) await this.post(chatId, dm, rest);
          return;
        }
      }
    }

    const thread = this.linkedThread(chatId) ?? this.defaultThread(chatId);
    if (!thread) {
      await this.send(chatId, "You have no bots yet. Create one in the crewbase dashboard or with `crewbase bot add`.");
      return;
    }
    await this.post(chatId, thread, text);
  }

  private async post(chatId: number, thread: Thread, text: string): Promise<void> {
    let runs: Promise<Run>[];
    try {
      ({ runs } = this.crew.postUserMessage(thread.id, text));
    } catch (e) {
      await this.send(chatId, errorText(e));
      return;
    }
    for (const run of runs) run.catch(() => undefined);
    await this.opts.api("sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => undefined);
  }

  private async runCommand(chatId: number, name: string, arg: string): Promise<void> {
    switch (name) {
      case "start":
      case "help": {
        const thread = this.linkedThread(chatId) ?? this.defaultThread(chatId);
        await this.send(chatId, thread ? `${HELP}\n\nThis chat is linked to ${this.label(thread)}.` : HELP);
        return;
      }
      case "bots": {
        const current = this.linkedThread(chatId)?.id;
        const bots = this.crew.store.listBots();
        const channels = this.crew.store.listThreads().filter((t) => t.kind === "channel");
        if (!bots.length) {
          await this.send(chatId, "You have no bots yet. Create one in the crewbase dashboard or with `crewbase bot add`.");
          return;
        }
        const lines = bots.map((b) => {
          const dm = this.crew.store.findDm(b.id);
          return `${dm && dm.id === current ? "▶ " : ""}@${b.handle} — ${b.name} (${b.provider}): ${b.job}`;
        });
        if (channels.length) {
          lines.push("", "Channels:");
          for (const c of channels) lines.push(`${c.id === current ? "▶ " : ""}#${c.name}`);
        }
        await this.send(chatId, lines.join("\n"));
        return;
      }
      case "use": {
        const target = this.findTarget(arg);
        if (!target) {
          await this.send(chatId, arg ? `I couldn't find "${arg}". Send /bots to see what's there.` : "Tell me which one, e.g. /use scout or /use #launch.");
          return;
        }
        this.link(chatId, target.id);
        await this.send(chatId, `Now talking to ${this.label(target)}.`);
        return;
      }
      case "where": {
        const thread = this.linkedThread(chatId) ?? this.defaultThread(chatId);
        await this.send(chatId, thread ? `This chat is linked to ${this.label(thread)}.` : "This chat isn't linked to anything yet.");
        return;
      }
      case "stop": {
        const thread = this.linkedThread(chatId);
        const active = thread
          ? this.crew.store.listRuns({ threadId: thread.id, limit: 100 }).filter((r) => r.status === "queued" || r.status === "running")
          : [];
        let stopped = 0;
        for (const run of active) if (this.crew.cancelRun(run.id)) stopped++;
        await this.send(chatId, stopped ? `Stopping ${stopped} run${stopped === 1 ? "" : "s"}.` : "Nothing is running here.");
        return;
      }
    }
  }

  private async handleCallback(cb: TgCallbackQuery): Promise<void> {
    if (!this.allowed.has(cb.from.id) || cb.message?.chat.type !== "private") {
      await this.opts.api("answerCallbackQuery", { callback_query_id: cb.id, text: "You're not allowed to answer this." }).catch(() => undefined);
      return;
    }
    const match = APPROVAL_DATA.exec(cb.data ?? "");
    if (!match) {
      await this.opts.api("answerCallbackQuery", { callback_query_id: cb.id }).catch(() => undefined);
      return;
    }
    // Only the chat the prompt was sent to can answer it, whatever the button data claims.
    const sentTo = this.approvalMessages.get(match[1]) ?? [];
    if (!sentTo.some((m) => m.chatId === cb.message?.chat.id)) {
      await this.opts.api("answerCallbackQuery", { callback_query_id: cb.id, text: "That request was already handled." }).catch(() => undefined);
      return;
    }
    let answer: string;
    try {
      const resolved = this.crew.resolveApproval(match[1], match[2] as "allow" | "deny");
      answer = resolved.status === "allowed" ? "Allowed once" : "Denied";
    } catch {
      answer = "That request was already handled.";
    }
    await this.opts.api("answerCallbackQuery", { callback_query_id: cb.id, text: answer }).catch(() => undefined);
  }

  // ---- outbound -----------------------------------------------------------

  private async onBusEvent(event: BusEvent): Promise<void> {
    if (event.type === "run.updated" && TERMINAL.has(event.run.status)) return this.reportRun(event.run);
    if (event.type === "approval.updated") return this.reportApproval(event.approval);
  }

  private async reportRun(run: Run): Promise<void> {
    const chats = this.chatsFor(run.threadId);
    if (!chats.length || this.reported.has(run.id)) return;
    this.reported.add(run.id);
    if (this.reported.size > 1000) this.reported.delete(this.reported.values().next().value as string);
    const bot = this.crew.store.getBot(run.botId);
    const who = bot ? `${bot.name} (@${bot.handle})` : "A bot";
    let text: string;
    if (run.status === "succeeded") {
      const reply = run.messageId ? this.crew.store.getMessage(run.messageId)?.text : undefined;
      text = `${who}:\n${reply?.trim() || "(no reply)"}`;
    } else if (run.status === "failed") {
      text = `⚠️ ${who} failed: ${run.error ?? "unknown error"}`;
    } else {
      text = `${who} stopped.`;
    }
    for (const chatId of chats) await this.send(chatId, text);
  }

  private async reportApproval(approval: ApprovalRequest): Promise<void> {
    if (approval.status === "pending") {
      const chats = this.chatsFor(approval.threadId);
      if (!chats.length) return;
      const bot = this.crew.store.getBot(approval.botId);
      const text = approvalText(approval, bot);
      const sent: { chatId: number; messageId: number; text: string }[] = [];
      this.approvalsInFlight.set(approval.id, null);
      try {
        for (const chatId of chats) {
          const msg = await this.opts.api<TgMessage>("sendMessage", {
            chat_id: chatId,
            text,
            reply_markup: {
              inline_keyboard: [
                [
                  { text: "Allow once", callback_data: `ap:${approval.id}:allow` },
                  { text: "Deny", callback_data: `ap:${approval.id}:deny` },
                ],
              ],
            },
          });
          sent.push({ chatId, messageId: msg.message_id, text });
        }
      } catch (e) {
        this.approvalsInFlight.delete(approval.id);
        throw e;
      }
      const endedMeanwhile = this.approvalsInFlight.get(approval.id);
      this.approvalsInFlight.delete(approval.id);
      this.approvalMessages.set(approval.id, sent);
      if (endedMeanwhile) await this.reportApproval(endedMeanwhile);
      return;
    }
    if (this.approvalsInFlight.has(approval.id)) {
      this.approvalsInFlight.set(approval.id, approval);
      return;
    }
    const sent = this.approvalMessages.get(approval.id);
    if (!sent) return;
    this.approvalMessages.delete(approval.id);
    const outcome = approval.status === "allowed" ? "✅ Allowed once" : approval.status === "expired" ? "⌛ No answer in time, so it was denied" : "🚫 Denied";
    for (const m of sent) {
      await this.opts
        .api("editMessageText", { chat_id: m.chatId, message_id: m.messageId, text: `${m.text}\n\n${outcome}` })
        .catch(() => undefined);
    }
  }

  private async send(chatId: number, text: string): Promise<void> {
    for (const part of chunkText(text)) {
      await this.opts.api("sendMessage", { chat_id: chatId, text: part, link_preview_options: { is_disabled: true } });
    }
  }

  // ---- links --------------------------------------------------------------

  private chatsFor(threadId: string): number[] {
    const chats: number[] = [];
    for (const [chat, thread] of this.links) if (thread === threadId && this.allowed.has(Number(chat))) chats.push(Number(chat));
    return chats;
  }

  private linkedThread(chatId: number): Thread | undefined {
    const id = this.links.get(String(chatId));
    if (!id) return undefined;
    const thread = this.crew.store.getThread(id);
    if (!thread) {
      this.links.delete(String(chatId));
      this.saveLinks();
    }
    return thread;
  }

  /** First message in a new chat goes to the first bot's DM, and the chat stays linked to it. */
  private defaultThread(chatId: number): Thread | undefined {
    const first = this.crew.store.listBots()[0];
    const dm = first ? this.crew.store.findDm(first.id) : undefined;
    if (dm) this.link(chatId, dm.id);
    return dm;
  }

  private link(chatId: number, threadId: string): void {
    this.links.set(String(chatId), threadId);
    this.saveLinks();
  }

  private saveLinks(): void {
    this.opts.onLinksChanged?.(Object.fromEntries(this.links));
  }

  private findTarget(arg: string): Thread | undefined {
    const name = arg.trim().replace(/^[@#]/, "").toLowerCase();
    if (!name) return undefined;
    if (!arg.trim().startsWith("#")) {
      const bot = this.crew.store.getBotByHandle(name);
      const dm = bot ? this.crew.store.findDm(bot.id) : undefined;
      if (dm) return dm;
    }
    return this.crew.store.listThreads().find((t) => t.kind === "channel" && t.name.toLowerCase() === name);
  }

  private label(thread: Thread): string {
    if (thread.kind === "channel") return `#${thread.name}`;
    const bot = thread.botIds[0] ? this.crew.store.getBot(thread.botIds[0]) : undefined;
    return bot ? `${bot.name} (@${bot.handle})` : thread.name;
  }
}

function approvalText(approval: ApprovalRequest, bot: Bot | undefined): string {
  const who = bot ? `${bot.name} (@${bot.handle})` : "A bot";
  const lines = [`🔐 ${who} wants to use ${approval.tool}:`, approval.summary];
  if (approval.note) lines.push("", `The bot says (unverified): ${approval.note}`);
  return lines.join("\n");
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}
