import type { Crew } from "../engine/crew.js";
import type { Scheduler } from "../engine/scheduler.js";

/** Seeds a demo crew on the built-in mock provider so anyone can try crewbase with zero setup. */
export function seedDemo(crew: Crew, scheduler: Scheduler): void {
  if (crew.store.listBots().length > 0) return;
  const pm = crew.createBot({
    handle: "atlas",
    name: "Atlas",
    emoji: "compass",
    job: "Product lead. Breaks fuzzy asks into a plan and hands pieces to the right teammate.",
    provider: "mock",
  });
  const dev = crew.createBot({
    handle: "forge",
    name: "Forge",
    emoji: "terminal",
    job: "Engineer. Writes and fixes code in the workspace.",
    provider: "mock",
  });
  const qa = crew.createBot({
    handle: "lens",
    name: "Lens",
    emoji: "search",
    job: "Reviewer. Reviews changes for bugs and missing tests.",
    provider: "mock",
  });
  const channel = crew.createChannel("launch", [pm.id, dev.id, qa.id]);
  crew.store.addMessage({
    threadId: channel.id,
    role: "system",
    text:
      "Demo crew on the built-in mock provider. Try: `@atlas MOCK_REPLY: Plan is ready. @forge can you build the landing page? @lens please review after.`\n\n" +
      "Swap any bot to Claude Code, Codex, Gemini CLI or opencode in its settings to make it real.",
  });
  scheduler.create({
    botId: pm.id,
    threadId: channel.id,
    name: "Standup",
    schedule: "weekdays",
    prompt: "/daily-brief",
    enabled: false,
  });
}
