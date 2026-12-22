import type { Bot, Message, Skill, Thread } from "../core/types.js";

export interface PromptContext {
  bot: Bot;
  thread: Thread;
  crew: Bot[];
  memory: string;
  memoryPath: string;
  skills: Skill[];
  /** Messages since this bot last spoke in the thread (oldest first), excluding the trigger. */
  transcript: Message[];
  trigger: { text: string; author: string };
  invokedSkill?: { skill: Skill; args: string };
  resumed: boolean;
}

const MAX_TRANSCRIPT_CHARS = 8000;

export function buildSystemPrompt(ctx: PromptContext): string {
  const { bot } = ctx;
  const lines = [
    `You are ${bot.name} (@${bot.handle}), a persistent AI teammate running inside crewbase.`,
    `Your job: ${bot.job}`,
    "",
    "## Memory",
    `Your long-term memory lives in ${ctx.memoryPath}. It is loaded into every conversation.`,
    "When you learn something durable (user preferences, project facts, decisions, open commitments), update that file: keep it short, organized and current. Never store secrets in it.",
    "",
    "<memory>",
    ctx.memory.trim() || "(empty)",
    "</memory>",
  ];

  const teammates = ctx.crew.filter((b) => b.id !== bot.id);
  if (teammates.length) {
    lines.push("", "## Your crew");
    for (const t of teammates) lines.push(`- @${t.handle} (${t.name}): ${t.job}`);
    if (ctx.thread.kind === "channel") {
      lines.push(
        "",
        "You are in a shared channel. To hand off or ask a teammate who is in this channel, mention them with @handle in your reply; they will see your message and answer. Only mention someone when you actually need them.",
      );
    }
  }

  const enabled = ctx.skills.filter((s) => bot.skills.includes(s.name));
  if (enabled.length) {
    lines.push("", "## Skills you can use", "When one of these fits the request, follow it:");
    for (const s of enabled) lines.push(`- ${s.name}: ${s.description}`);
  }

  lines.push(
    "",
    "## Style",
    "Reply like a sharp teammate in chat: lead with the answer, keep it tight, use markdown when it helps.",
  );
  return lines.join("\n");
}

function author(m: Message, crew: Bot[]): string {
  if (m.role === "user") return "user";
  if (m.role === "system") return "system";
  const b = crew.find((x) => x.id === m.botId);
  return b ? `@${b.handle}` : "bot";
}

export function buildUserPrompt(ctx: PromptContext): string {
  const parts: string[] = [];
  if (ctx.transcript.length) {
    let used = 0;
    const kept: string[] = [];
    for (const m of [...ctx.transcript].reverse()) {
      const line = `${author(m, ctx.crew)}: ${m.text}`;
      if (used + line.length > MAX_TRANSCRIPT_CHARS) break;
      used += line.length;
      kept.unshift(line);
    }
    const heading =
      ctx.thread.kind === "channel"
        ? `## Channel #${ctx.thread.name} — new messages since you last spoke`
        : "## Earlier in this chat — messages since your last reply (another model answered while you were unavailable)";
    parts.push(heading, kept.join("\n\n"), "");
  }
  if (ctx.invokedSkill) {
    parts.push(
      `## Skill: ${ctx.invokedSkill.skill.name}`,
      ctx.invokedSkill.skill.body,
      "",
      "## Request",
      `From ${ctx.trigger.author}: ${ctx.invokedSkill.args || "(no arguments)"}`,
    );
  } else {
    parts.push("## Request", `From ${ctx.trigger.author}: ${ctx.trigger.text}`);
  }
  return parts.join("\n");
}

/** Finds @handles of crew members mentioned in text. */
export function extractMentions(text: string, crew: Bot[]): Bot[] {
  const found = new Map<string, Bot>();
  for (const match of text.matchAll(/(^|[^\w@])@([a-zA-Z0-9][\w-]{0,31})/g)) {
    const handle = match[2].toLowerCase();
    const bot = crew.find((b) => b.handle.toLowerCase() === handle);
    if (bot) found.set(bot.id, bot);
  }
  return [...found.values()];
}
