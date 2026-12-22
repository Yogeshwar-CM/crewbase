import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Crew } from "../src/engine/crew.js";
import { tempHome } from "./helpers.js";

let env: ReturnType<typeof tempHome>;
let crew: Crew;
beforeEach(() => {
  env = tempHome();
  crew = new Crew(env.paths);
});
afterEach(() => {
  crew.close();
  env.cleanup();
});

describe("message search", () => {
  it("finds text in any thread, newest first, with a snippet and the thread", () => {
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const dm = crew.store.findDm(scout.id)!;
    const channel = crew.createChannel("launch", [scout.id]);
    crew.store.addMessage({ threadId: dm.id, role: "user", text: "What did the Stripe webhook return?" });
    crew.store.addMessage({ threadId: channel.id, role: "bot", botId: scout.id, text: `${"x".repeat(200)} the stripe WEBHOOK failed twice ${"y".repeat(200)}` });
    crew.store.addMessage({ threadId: dm.id, role: "system", text: "stripe webhook system note" });

    const hits = crew.store.searchMessages("stripe webhook");
    expect(hits).toHaveLength(2);
    expect(hits[0].threadName).toBe("launch");
    expect(hits[0].threadKind).toBe("channel");
    expect(hits[0].snippet.startsWith("…")).toBe(true);
    expect(hits[0].snippet.endsWith("…")).toBe(true);
    expect(hits[0].snippet.toLowerCase()).toContain("stripe webhook failed");
    expect(hits[1].role).toBe("user");
  });

  it("treats % and _ literally and ignores very short queries", () => {
    const scout = crew.createBot({ handle: "scout", job: "Helps", provider: "mock" });
    const dm = crew.store.findDm(scout.id)!;
    crew.store.addMessage({ threadId: dm.id, role: "user", text: "coverage is 100% now" });
    crew.store.addMessage({ threadId: dm.id, role: "user", text: "nothing to see" });
    expect(crew.store.searchMessages("0%")).toHaveLength(1);
    expect(crew.store.searchMessages("%")).toHaveLength(0);
    expect(crew.store.searchMessages("_o")).toHaveLength(0);
    expect(crew.store.searchMessages("n")).toHaveLength(0);
  });
});
