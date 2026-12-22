import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Paths } from "../core/paths.js";

/** Settings for the Telegram bridge, kept in `~/.crewbase/telegram.json` (mode 0600). */
export interface TelegramConfig {
  /** Bot token from @BotFather. Never logged or sent to the dashboard. */
  token: string;
  /** Telegram user ids allowed to talk to the crew. Everyone else is ignored. */
  allowedUserIds: number[];
  /** Which crewbase thread each Telegram chat is linked to (chat id -> thread id). */
  links: Record<string, string>;
}

const TOKEN = /^\d{5,}:[A-Za-z0-9_-]{30,}$/;

export function telegramConfigPath(paths: Paths): string {
  return join(paths.home, "telegram.json");
}

export function isTelegramToken(token: string): boolean {
  return TOKEN.test(token.trim());
}

export function loadTelegramConfig(paths: Paths): TelegramConfig | null {
  const envToken = process.env.CREWBASE_TELEGRAM_TOKEN?.trim();
  const file = telegramConfigPath(paths);
  let saved: Partial<TelegramConfig> = {};
  if (existsSync(file)) {
    try {
      saved = JSON.parse(readFileSync(file, "utf8")) as Partial<TelegramConfig>;
    } catch {
      throw new Error(`${file} is not valid JSON. Fix it or run \`crewbase telegram off\` and set it up again.`);
    }
  }
  const token = envToken || saved.token?.trim();
  if (!token) return null;
  const envIds = envAllowedUserIds();
  const savedIds = Array.isArray(saved.allowedUserIds)
    ? saved.allowedUserIds.filter((n): n is number => Number.isSafeInteger(n) && n > 0)
    : [];
  return {
    token,
    allowedUserIds: [...new Set([...savedIds, ...envIds])],
    links: saved.links && typeof saved.links === "object" ? { ...saved.links } : {},
  };
}

/** Only what is saved in the file, without anything from the environment. */
export function readTelegramFile(paths: Paths): Partial<TelegramConfig> {
  const file = telegramConfigPath(paths);
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Partial<TelegramConfig>;
  } catch {
    throw new Error(`${file} is not valid JSON. Fix it or run \`crewbase telegram off\` and set it up again.`);
  }
}

/** User ids allowed by the file alone (not CREWBASE_TELEGRAM_ALLOW). */
export function savedAllowedUserIds(paths: Paths): number[] {
  const ids = readTelegramFile(paths).allowedUserIds;
  return Array.isArray(ids) ? ids.filter((n): n is number => Number.isSafeInteger(n) && n > 0) : [];
}

export function envAllowedUserIds(): number[] {
  return (process.env.CREWBASE_TELEGRAM_ALLOW ?? "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isSafeInteger(n) && n > 0);
}

export function saveTelegramConfig(paths: Paths, config: TelegramConfig): void {
  const file = telegramConfigPath(paths);
  writeFileSync(file, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
  try {
    chmodSync(file, 0o600);
  } catch {
    // best effort on filesystems without POSIX modes
  }
}

/**
 * Updates the saved file without copying an env-provided token into it.
 * Used by the running bridge to remember which thread each chat is linked to.
 */
export function updateTelegramFile(paths: Paths, patch: Partial<TelegramConfig>): void {
  const file = telegramConfigPath(paths);
  let saved: Partial<TelegramConfig> = {};
  if (existsSync(file)) {
    try {
      saved = JSON.parse(readFileSync(file, "utf8")) as Partial<TelegramConfig>;
    } catch {
      return; // never overwrite a file the user is editing by hand
    }
  }
  const next = { allowedUserIds: [], links: {}, ...saved, ...patch };
  writeFileSync(file, JSON.stringify(next, null, 2) + "\n", { mode: 0o600 });
  try {
    chmodSync(file, 0o600);
  } catch {
    // best effort on filesystems without POSIX modes
  }
}

export function removeTelegramConfig(paths: Paths): boolean {
  const file = telegramConfigPath(paths);
  if (!existsSync(file)) return false;
  rmSync(file);
  return true;
}
