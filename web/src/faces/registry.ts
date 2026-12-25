import { resolveFace, type FaceSpec } from "./core";

interface Entry {
  handle: string;
  emoji?: string | null;
  name?: string | null;
}

/** handle and display name -> bot, refreshed whenever the bot list changes. */
const byHandle = new Map<string, Entry>();
const byName = new Map<string, Entry>();
let lastBots: unknown = null;

export function syncFaceRegistry(
  bots: ReadonlyArray<{ handle: string; name?: string | null; emoji?: string | null }>,
): void {
  if (bots === lastBots) return;
  lastBots = bots;
  byHandle.clear();
  byName.clear();
  for (const bot of bots) {
    const entry = { handle: bot.handle, emoji: bot.emoji, name: bot.name };
    byHandle.set(bot.handle.toLowerCase(), entry);
    if (bot.name) byName.set(bot.name.trim().toLowerCase(), entry);
  }
}

/** Face for a bot, looked up by handle first, then by display name. */
export function faceForHandle(key: string): FaceSpec {
  const k = (key || "").trim().toLowerCase();
  const entry = byHandle.get(k) ?? byName.get(k);
  return entry ? resolveFace(entry.handle, entry.emoji) : resolveFace(k);
}

/** Display name for a bot, looked up by handle or name; falls back to the key itself. */
export function nameForHandle(key: string): string {
  const k = (key || "").trim().toLowerCase();
  const entry = byHandle.get(k) ?? byName.get(k);
  return entry?.name?.trim() || key || "Bot";
}
