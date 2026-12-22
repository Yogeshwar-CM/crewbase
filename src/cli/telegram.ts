import { randomInt } from "node:crypto";
import { createInterface } from "node:readline/promises";
import type { Paths } from "../core/paths.js";
import { createTelegramApi, TelegramError, type TelegramApi, type TgUpdate, type TgUser } from "../bridges/telegram.js";
import {
  envAllowedUserIds,
  isTelegramToken,
  loadTelegramConfig,
  readTelegramFile,
  removeTelegramConfig,
  saveTelegramConfig,
  savedAllowedUserIds,
  telegramConfigPath,
  updateTelegramFile,
  type TelegramConfig,
} from "../bridges/telegram-config.js";

export const TELEGRAM_HELP = `crewbase telegram: talk to your crew from your phone

  crewbase telegram setup [token]   connect a Telegram bot (make one with @BotFather)
  crewbase telegram pair            link your Telegram account with a one-time code
  crewbase telegram allow <userId>  let a Telegram user id talk to your crew
  crewbase telegram revoke <userId> remove a user id from the allowlist
  crewbase telegram status          show the bot and who is allowed
  crewbase telegram off             forget the bot token and allowlist

The bridge runs while \`crewbase\` is running. It long-polls Telegram from this
machine, so it needs no public URL. Only allowlisted users in private chats are answered.`;

async function ask(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

function describeUser(user: TgUser): string {
  const name = [user.first_name, user.username ? `@${user.username}` : ""].filter(Boolean).join(" ");
  return name ? `${name} (${user.id})` : String(user.id);
}

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** An 8-character one-time code without look-alike characters (0/O, 1/I/L). */
export function pairingCode(): string {
  let code = "";
  for (let i = 0; i < 8; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

/** Waits for `/pair <code>` in a private chat and returns who sent it. */
export async function waitForPairing(api: TelegramApi, code: string, timeoutMs: number): Promise<TgUser | null> {
  const deadline = Date.now() + timeoutMs;
  let offset = 0;
  while (Date.now() < deadline) {
    const timeout = Math.max(1, Math.min(20, Math.floor((deadline - Date.now()) / 1000)));
    const updates = await api<TgUpdate[]>("getUpdates", { offset, timeout, allowed_updates: ["message"] });
    for (const u of updates ?? []) {
      offset = Math.max(offset, u.update_id + 1);
      const m = u.message;
      if (!m?.from || m.chat.type !== "private") continue;
      if (m.text?.trim().toUpperCase() === `/PAIR ${code.toUpperCase()}`) {
        // Acknowledge what we read so the server doesn't process it again.
        await api("getUpdates", { offset, timeout: 0 }).catch(() => undefined);
        await api("sendMessage", { chat_id: m.chat.id, text: "Paired. Your crew will answer here while crewbase is running." }).catch(
          () => undefined,
        );
        return m.from;
      }
    }
  }
  if (offset) await api("getUpdates", { offset, timeout: 0 }).catch(() => undefined);
  return null;
}

function requireConfig(paths: Paths): TelegramConfig {
  const config = loadTelegramConfig(paths);
  if (!config) throw new Error("Telegram isn't set up yet. Run `crewbase telegram setup` first.");
  return config;
}

function parseUserId(value: string | undefined): number {
  const id = Number(value);
  if (!value || !Number.isSafeInteger(id) || id <= 0) throw new Error("Give a numeric Telegram user id, e.g. `crewbase telegram allow 123456789`.");
  return id;
}

async function pair(paths: Paths, config: TelegramConfig): Promise<void> {
  const api = createTelegramApi(config.token);
  const me = await api<TgUser>("getMe");
  const code = pairingCode();
  console.log(`\nIn Telegram, open https://t.me/${me.username} and send:\n\n    /pair ${code}\n`);
  console.log("Waiting up to 3 minutes… (stop `crewbase` first if it's running, it reads the same messages)");
  let user: TgUser | null;
  try {
    user = await waitForPairing(api, code, 3 * 60_000);
  } catch (e) {
    if (e instanceof TelegramError && e.code === 409) {
      throw new Error("crewbase (or another program) is already reading this bot's messages. Stop it and run `crewbase telegram pair` again.");
    }
    throw e;
  }
  if (!user) {
    console.log("No pairing message arrived. Run `crewbase telegram pair` to try again.");
    return;
  }
  // Only the file changes: nothing from the environment (token or ids) is written to disk.
  updateTelegramFile(paths, { allowedUserIds: [...new Set([...savedAllowedUserIds(paths), user.id])] });
  console.log(`Paired with ${describeUser(user)}. Start crewbase and message your bot.`);
}

export async function telegramCommand(paths: Paths, positionals: string[]): Promise<void> {
  const [sub, arg] = positionals;
  switch (sub) {
    case "setup": {
      const token = (arg ?? process.env.CREWBASE_TELEGRAM_TOKEN ?? (await ask("Bot token from @BotFather: "))).trim();
      if (!isTelegramToken(token)) throw new Error("That doesn't look like a bot token. It looks like 123456789:AA… and comes from @BotFather.");
      let me: TgUser;
      try {
        me = await createTelegramApi(token)<TgUser>("getMe");
      } catch (e) {
        if (e instanceof TelegramError && e.code === 401) throw new Error("Telegram didn't accept that token. Copy it again from @BotFather.");
        throw e;
      }
      const saved = readTelegramFile(paths);
      const config: TelegramConfig = {
        token,
        allowedUserIds: savedAllowedUserIds(paths),
        links: saved.links && typeof saved.links === "object" ? saved.links : {},
      };
      saveTelegramConfig(paths, config);
      console.log(`Connected @${me.username}. Saved to ${telegramConfigPath(paths)} (readable only by you).`);
      if (!config.allowedUserIds.length && !envAllowedUserIds().length) await pair(paths, config);
      return;
    }
    case "pair":
      return pair(paths, requireConfig(paths));
    case "allow": {
      requireConfig(paths);
      const id = parseUserId(arg);
      updateTelegramFile(paths, { allowedUserIds: [...new Set([...savedAllowedUserIds(paths), id])] });
      console.log(`Telegram user ${id} can now talk to your crew. Restart crewbase if it's running.`);
      return;
    }
    case "revoke": {
      requireConfig(paths);
      const id = parseUserId(arg);
      updateTelegramFile(paths, { allowedUserIds: savedAllowedUserIds(paths).filter((u) => u !== id) });
      console.log(`Removed ${id}. Restart crewbase if it's running.`);
      if (envAllowedUserIds().includes(id)) console.log(`${id} is still allowed by CREWBASE_TELEGRAM_ALLOW in your environment.`);
      return;
    }
    case "status": {
      const config = loadTelegramConfig(paths);
      if (!config) {
        console.log("Telegram isn't set up. Run `crewbase telegram setup`.");
        return;
      }
      let name = "(couldn't reach Telegram)";
      try {
        name = `@${(await createTelegramApi(config.token)<TgUser>("getMe")).username}`;
      } catch (e) {
        if (e instanceof TelegramError && e.code === 401) name = "(token rejected, run setup again)";
      }
      console.log(`Bot       ${name}`);
      console.log(`Allowed   ${config.allowedUserIds.length ? config.allowedUserIds.join(", ") : "nobody yet (run `crewbase telegram pair`)"}`);
      console.log(`Chats     ${Object.keys(config.links).length} linked`);
      return;
    }
    case "off": {
      const removed = removeTelegramConfig(paths);
      console.log(removed ? "Telegram bridge turned off. Restart crewbase if it's running." : "Telegram wasn't set up.");
      if (process.env.CREWBASE_TELEGRAM_TOKEN) console.log("CREWBASE_TELEGRAM_TOKEN is still set in your environment, so the bridge will start again until you unset it.");
      return;
    }
    default:
      console.log(TELEGRAM_HELP);
  }
}
