import { readFileSync, statSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chunkText, createTelegramApi, TelegramBridge, TelegramError, type TgUpdate } from "../src/bridges/telegram.js";
import { loadTelegramConfig, saveTelegramConfig, telegramConfigPath, updateTelegramFile } from "../src/bridges/telegram-config.js";
import { pairingCode, telegramCommand, waitForPairing } from "../src/cli/telegram.js";
import { Crew } from "../src/engine/crew.js";
import { tempHome, until } from "./helpers.js";

interface Call {
  method: string;
  params: Record<string, any>;
}

/** Records every Bot API call and answers like Telegram would. */
function fakeApi(updates: TgUpdate[][] = []) {
  const calls: Call[] = [];
  let nextId = 100;
  const api = async <T>(method: string, params: Record<string, any> = {}): Promise<T> => {
    calls.push({ method, params });
    if (method === "getUpdates") {
      const batch = updates.shift();
      // An empty long poll holds the request open on the real API.
      if (!batch) await new Promise((r) => setTimeout(r, 20));
      return (batch ?? []) as T;
    }
    if (method === "sendMessage") return { message_id: nextId++, date: 0, chat: { id: params.chat_id, type: "private" } } as T;
    return true as T;
  };
  const sent = (chatId?: number) =>
    calls.filter((c) => c.method === "sendMessage" && (chatId === undefined || c.params.chat_id === chatId)).map((c) => c.params.text as string);
  return { api, calls, sent };
}

const OWNER = 111;
const STRANGER = 999;
let updateId = 1;
const now = () => Math.floor(Date.now() / 1000);
const dm = (from: number, text: string, date = now()): TgUpdate => ({
  update_id: updateId++,
  message: { message_id: updateId, date, chat: { id: from, type: "private" }, from: { id: from, first_name: "Test" }, text },
});

let env: ReturnType<typeof tempHome>;
let crew: Crew;
let bridge: TelegramBridge | undefined;

beforeEach(() => {
  env = tempHome();
  crew = new Crew(env.paths, { approvalTimeoutMs: 5000 });
});

afterEach(async () => {
  await bridge?.stop();
  bridge = undefined;
  crew.close();
  env.cleanup();
});

function makeBridge(fake: ReturnType<typeof fakeApi>, links: Record<string, string> = {}, onLinksChanged?: (l: Record<string, string>) => void) {
  bridge = new TelegramBridge(crew, { api: fake.api, allowedUserIds: [OWNER], links, onLinksChanged, log: () => undefined });
  bridge.attach();
  return bridge;
}

describe("telegram bridge", () => {
  it("answers only allowlisted users, and tells a stranger how to pair once", async () => {
    crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const fake = fakeApi();
    const b = makeBridge(fake);
    await b.handleUpdate(dm(STRANGER, "MOCK_REPLY: hi"));
    await b.handleUpdate(dm(STRANGER, "MOCK_REPLY: hi again"));
    expect(fake.sent(STRANGER)).toHaveLength(1);
    expect(fake.sent(STRANGER)[0]).toContain(`crewbase telegram allow ${STRANGER}`);
    const scout = crew.store.getBotByHandle("scout")!;
    expect(crew.store.listMessages(crew.store.findDm(scout.id)!.id)).toHaveLength(0);
  });

  it("ignores group chats and messages sent long before it started", async () => {
    crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const fake = fakeApi();
    const b = makeBridge(fake);
    await b.handleUpdate({
      update_id: updateId++,
      message: { message_id: 1, date: now(), chat: { id: -5, type: "group" }, from: { id: OWNER }, text: "MOCK_REPLY: hi" },
    });
    await b.handleUpdate(dm(OWNER, "MOCK_REPLY: old", now() - 3600));
    expect(fake.calls).toHaveLength(0);
  });

  it("sends a message to the first bot's DM and mirrors the reply back", async () => {
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const fake = fakeApi();
    let saved: Record<string, string> = {};
    const b = makeBridge(fake, {}, (l) => (saved = l));
    await b.handleUpdate(dm(OWNER, "MOCK_REPLY: hello from my phone"));
    const reply = await until(() => fake.sent(OWNER).find((t) => t.includes("hello from my phone")));
    expect(reply).toBe("Scout (@scout):\nhello from my phone");
    expect(saved).toEqual({ [String(OWNER)]: crew.store.findDm(scout.id)!.id });
    expect(fake.calls.some((c) => c.method === "sendChatAction")).toBe(true);
  });

  it("switches bots with @handle and /use, and lists them with /bots", async () => {
    crew.createBot({ handle: "scout", job: "Watches repos", provider: "mock" });
    const forge = crew.createBot({ handle: "forge", job: "Builds things", provider: "mock" });
    const fake = fakeApi();
    const b = makeBridge(fake);

    await b.handleUpdate(dm(OWNER, "@forge MOCK_REPLY: on it"));
    await until(() => fake.sent(OWNER).find((t) => t === "Forge (@forge):\non it"));
    expect(fake.sent(OWNER)).toContain("Now talking to Forge (@forge).");
    const forgeDm = crew.store.findDm(forge.id)!;
    expect(crew.store.listMessages(forgeDm.id)[0].text).toBe("MOCK_REPLY: on it");

    await b.handleUpdate(dm(OWNER, "/use scout"));
    expect(fake.sent(OWNER).at(-1)).toBe("Now talking to Scout (@scout).");

    await b.handleUpdate(dm(OWNER, "/bots"));
    const list = fake.sent(OWNER).at(-1)!;
    expect(list).toContain("▶ @scout — Scout (mock): Watches repos");
    expect(list).toContain("@forge — Forge (mock): Builds things");

    await b.handleUpdate(dm(OWNER, "/use nobody"));
    expect(fake.sent(OWNER).at(-1)).toContain('couldn\'t find "nobody"');
  });

  it("links a chat to a channel, where @mentions stay channel routing", async () => {
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const forge = crew.createBot({ handle: "forge", job: "Builds", provider: "mock" });
    const channel = crew.createChannel("launch", [scout.id, forge.id]);
    const fake = fakeApi();
    const b = makeBridge(fake);
    await b.handleUpdate(dm(OWNER, "/use #launch"));
    expect(fake.sent(OWNER).at(-1)).toBe("Now talking to #launch.");
    await b.handleUpdate(dm(OWNER, "@forge MOCK_REPLY: shipping"));
    await until(() => fake.sent(OWNER).find((t) => t === "Forge (@forge):\nshipping"));
    expect(crew.store.listMessages(channel.id)[0].text).toBe("@forge MOCK_REPLY: shipping");
  });

  it("sends routine results from a linked thread to the phone", async () => {
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const thread = crew.store.findDm(scout.id)!;
    const fake = fakeApi();
    makeBridge(fake, { [String(OWNER)]: thread.id });
    const routine = crew.store.createRoutine({
      botId: scout.id,
      threadId: thread.id,
      name: "Morning brief",
      schedule: "0 9 * * *",
      prompt: "MOCK_REPLY: all quiet overnight",
      enabled: true,
    });
    await crew.runRoutine(routine.id);
    await until(() => fake.sent(OWNER).find((t) => t === "Scout (@scout):\nall quiet overnight"));
  });

  it("asks for approvals with buttons and resolves them from a button press", async () => {
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock", permission: "workspace" });
    const thread = crew.store.findDm(scout.id)!;
    const fake = fakeApi();
    const b = makeBridge(fake, { [String(OWNER)]: thread.id });
    const { runs } = crew.postUserMessage(thread.id, "MOCK_APPROVAL");
    const prompt = await until(() => fake.calls.find((c) => c.method === "sendMessage" && c.params.reply_markup));
    expect(prompt.params.text).toContain("Scout (@scout) wants to use shell");
    const [[allow, deny]] = prompt.params.reply_markup.inline_keyboard;
    expect(deny.callback_data).toMatch(/:deny$/);

    // A stranger pressing the button changes nothing.
    const pressedOn = (chat: number, type = "private") => ({ message_id: 1, date: now(), chat: { id: chat, type } });
    await b.handleUpdate({ update_id: updateId++, callback_query: { id: "cb0", from: { id: STRANGER }, data: allow.callback_data, message: pressedOn(STRANGER) } });
    expect(crew.listApprovals(thread.id)).toHaveLength(1);

    await b.handleUpdate({ update_id: updateId++, callback_query: { id: "cb1", from: { id: OWNER }, data: allow.callback_data, message: pressedOn(OWNER) } });
    const [run] = await crew.settle(runs);
    expect(run.status).toBe("succeeded");
    await until(() => fake.calls.find((c) => c.method === "editMessageText" && c.params.text.includes("Allowed once")));
    await until(() => fake.sent(OWNER).find((t) => t === "Scout (@scout):\napproved-ok"));

    // Pressing again after it's settled is harmless.
    await b.handleUpdate({ update_id: updateId++, callback_query: { id: "cb2", from: { id: OWNER }, data: allow.callback_data, message: pressedOn(OWNER) } });
    const answers = fake.calls.filter((c) => c.method === "answerCallbackQuery").map((c) => c.params.text);
    expect(answers).toEqual(["You're not allowed to answer this.", "Allowed once", "That request was already handled."]);
  });

  it("stops what's running with /stop", async () => {
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const thread = crew.store.findDm(scout.id)!;
    const fake = fakeApi();
    const b = makeBridge(fake, { [String(OWNER)]: thread.id });
    const { runs } = crew.postUserMessage(thread.id, "MOCK_SLOW");
    await until(() => crew.store.listRuns({ threadId: thread.id }).find((r) => r.status === "running"));
    await b.handleUpdate(dm(OWNER, "/stop"));
    expect(fake.sent(OWNER)).toContain("Stopping 1 run.");
    const [run] = await crew.settle(runs);
    expect(run.status).toBe("cancelled");
    await until(() => fake.sent(OWNER).find((t) => t === "Scout (@scout) stopped."));
  });

  it("polls getUpdates and stops cleanly", async () => {
    crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const fake = fakeApi([[dm(OWNER, "MOCK_REPLY: polled")]]);
    bridge = new TelegramBridge(crew, { api: fake.api, allowedUserIds: [OWNER], pollTimeoutSec: 0, retryDelayMs: 10, log: () => undefined });
    bridge.start();
    await until(() => fake.sent(OWNER).find((t) => t === "Scout (@scout):\npolled"));
    const polls = fake.calls.filter((c) => c.method === "getUpdates");
    expect(polls[0].params.offset).toBe(0);
    expect(polls[1].params.offset).toBeGreaterThan(0);
    await bridge.stop();
    expect(bridge.isRunning).toBe(false);
  });

  it("turns itself off when Telegram rejects the token", async () => {
    const logs: string[] = [];
    const api = async () => {
      throw new TelegramError("getUpdates", 401, "Unauthorized");
    };
    bridge = new TelegramBridge(crew, { api: api as any, allowedUserIds: [OWNER], retryDelayMs: 10, log: (m) => logs.push(m) });
    bridge.start();
    await until(() => !bridge!.isRunning);
    expect(logs.join("\n")).toContain("rejected the bot token");
  });
});

describe("telegram helpers", () => {
  it("splits long replies under Telegram's limit, on line breaks when it can", () => {
    expect(chunkText("short")).toEqual(["short"]);
    const long = Array.from({ length: 300 }, (_, i) => `line ${i} ${"x".repeat(20)}`).join("\n");
    const parts = chunkText(long, 1000);
    expect(parts.every((p) => p.length <= 1000)).toBe(true);
    expect(parts.join("\n")).toBe(long);
    expect(chunkText("y".repeat(2500), 1000).map((p) => p.length)).toEqual([1000, 1000, 500]);
  });

  it("keeps the token out of API errors", async () => {
    const token = "123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij";
    const fetchImpl = (async () => new Response(JSON.stringify({ ok: false, error_code: 401, description: "Unauthorized" }), { status: 401 })) as typeof fetch;
    const err = (await createTelegramApi(token, fetchImpl)("getMe").catch((e: unknown) => e)) as Error;
    expect(err).toBeInstanceOf(TelegramError);
    expect(err.message).toBe("Telegram getMe failed (401): Unauthorized");
    expect(err.message.includes(token)).toBe(false);
  });

  it("saves the config privately and keeps an env token out of the file", () => {
    const token = "123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij";
    saveTelegramConfig(env.paths, { token, allowedUserIds: [OWNER], links: {} });
    if (process.platform !== "win32") expect(statSync(telegramConfigPath(env.paths)).mode & 0o777).toBe(0o600);
    expect(loadTelegramConfig(env.paths)).toEqual({ token, allowedUserIds: [OWNER], links: {} });

    process.env.CREWBASE_TELEGRAM_TOKEN = "999999:ZYXWVUTSRQPONMLKJIHGFEDCBAzyxwvutsrq";
    try {
      updateTelegramFile(env.paths, { links: { "1": "t" } });
      const file = JSON.parse(readFileSync(telegramConfigPath(env.paths), "utf8"));
      expect(file.token).toBe(token);
      expect(file.links).toEqual({ "1": "t" });
      expect(loadTelegramConfig(env.paths)?.token).toBe("999999:ZYXWVUTSRQPONMLKJIHGFEDCBAzyxwvutsrq");
    } finally {
      delete process.env.CREWBASE_TELEGRAM_TOKEN;
    }
  });

  it("pairs only on the exact one-time code in a private chat", async () => {
    const fake = fakeApi([
      [
        dm(STRANGER, "/pair 000000"),
        { update_id: updateId++, message: { message_id: 1, date: now(), chat: { id: -5, type: "group" }, from: { id: STRANGER }, text: "/pair 424242" } },
      ],
      [dm(OWNER, "/pair 424242")],
    ]);
    const user = await waitForPairing(fake.api, "424242", 5000);
    expect(user?.id).toBe(OWNER);
    expect(fake.sent(OWNER)[0]).toContain("Paired");
    expect(fake.sent(STRANGER)).toHaveLength(0);
  });

  it("only accepts the 8-character code it showed", () => {
    expect(pairingCode()).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(pairingCode()).not.toBe(pairingCode());
  });

  it("allow and revoke never write the environment's token or ids to the file", async () => {
    const token = "123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij";
    process.env.CREWBASE_TELEGRAM_TOKEN = token;
    process.env.CREWBASE_TELEGRAM_ALLOW = "777";
    const log = console.log;
    console.log = () => undefined;
    try {
      await telegramCommand(env.paths, ["allow", "555"]);
      let file = JSON.parse(readFileSync(telegramConfigPath(env.paths), "utf8"));
      expect(file.token).toBe(undefined);
      expect(file.allowedUserIds).toEqual([555]);
      expect(loadTelegramConfig(env.paths)?.allowedUserIds.sort()).toEqual([555, 777]);

      await telegramCommand(env.paths, ["revoke", "555"]);
      file = JSON.parse(readFileSync(telegramConfigPath(env.paths), "utf8"));
      expect(file.allowedUserIds).toEqual([]);
      expect(file.token).toBe(undefined);
    } finally {
      console.log = log;
      delete process.env.CREWBASE_TELEGRAM_TOKEN;
      delete process.env.CREWBASE_TELEGRAM_ALLOW;
    }
  });
});

describe("telegram bridge after review", () => {
  it("sends nothing to a chat whose user was revoked, and forgets its link", async () => {
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const thread = crew.store.findDm(scout.id)!;
    const fake = fakeApi();
    let saved: Record<string, string> | undefined;
    // STRANGER was linked before being revoked.
    makeBridge(fake, { [String(OWNER)]: thread.id, [String(STRANGER)]: thread.id }, (l) => (saved = l));
    expect(saved).toEqual({ [String(OWNER)]: thread.id });
    await crew.settle(crew.postUserMessage(thread.id, "MOCK_REPLY: secret plan").runs);
    await until(() => fake.sent(OWNER).find((t) => t.includes("secret plan")));
    expect(fake.sent(STRANGER)).toHaveLength(0);
  });

  it("answers an approval only from the private chat it was sent to", async () => {
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock", permission: "workspace" });
    const thread = crew.store.findDm(scout.id)!;
    const fake = fakeApi();
    const b = makeBridge(fake, { [String(OWNER)]: thread.id });
    const { runs } = crew.postUserMessage(thread.id, "MOCK_APPROVAL");
    const prompt = await until(() => fake.calls.find((c) => c.method === "sendMessage" && c.params.reply_markup));
    const [[allow]] = prompt.params.reply_markup.inline_keyboard;
    // The owner pressing a forged button from a group, or from another chat, is refused.
    await b.handleUpdate({
      update_id: updateId++,
      callback_query: { id: "g", from: { id: OWNER }, data: allow.callback_data, message: { message_id: 1, date: now(), chat: { id: -100, type: "group" } } },
    });
    await b.handleUpdate({
      update_id: updateId++,
      callback_query: { id: "o", from: { id: OWNER }, data: allow.callback_data, message: { message_id: 1, date: now(), chat: { id: 4242, type: "private" } } },
    });
    expect(crew.listApprovals(thread.id)).toHaveLength(1);
    await b.handleUpdate({
      update_id: updateId++,
      callback_query: { id: "ok", from: { id: OWNER }, data: allow.callback_data, message: { message_id: 1, date: now(), chat: { id: OWNER, type: "private" } } },
    });
    const [run] = await crew.settle(runs);
    expect(run.status).toBe("succeeded");
  });

  it("skips a message that is too old when it arrives, even long after start", async () => {
    crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const fake = fakeApi();
    bridge = new TelegramBridge(crew, { api: fake.api, allowedUserIds: [OWNER], maxMessageAgeSec: 60, log: () => undefined });
    bridge.attach();
    await bridge.handleUpdate(dm(OWNER, "MOCK_REPLY: late", now() - 120));
    expect(fake.calls).toHaveLength(0);
  });

  it("listens to the crew once even when attach() runs before start()", async () => {
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const thread = crew.store.findDm(scout.id)!;
    const fake = fakeApi();
    bridge = new TelegramBridge(crew, { api: fake.api, allowedUserIds: [OWNER], links: { [String(OWNER)]: thread.id }, pollTimeoutSec: 0, log: () => undefined });
    bridge.attach();
    bridge.start();
    await crew.settle(crew.postUserMessage(thread.id, "MOCK_REPLY: once").runs);
    await until(() => fake.sent(OWNER).find((t) => t.includes("once")));
    await new Promise((r) => setTimeout(r, 100));
    expect(fake.sent(OWNER).filter((t) => t.includes("once"))).toHaveLength(1);
  });
});

