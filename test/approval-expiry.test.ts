import { afterEach, describe, expect, it } from "vitest";
import { Crew } from "../src/engine/crew.js";
import { tempHome, until } from "./helpers.js";

describe("approval expiry", () => {
  const env = tempHome();
  let crew: Crew | undefined;
  afterEach(() => {
    crew?.close();
    env.cleanup();
  });

  it("says when an unanswered approval will be denied, so the app can count down", async () => {
    crew = new Crew(env.paths, { approvalTimeoutMs: 90_000 });
    const bot = crew.createBot({ handle: "scout", job: "Helps", provider: "mock", permission: "workspace" });
    const dm = crew.store.findDm(bot.id)!;
    const { runs } = crew.postUserMessage(dm.id, "MOCK_APPROVAL");
    const req = await until(() => crew!.listApprovals(dm.id)[0]);
    const window = new Date(req.expiresAt!).getTime() - new Date(req.createdAt).getTime();
    expect(Math.abs(window - 90_000)).toBeLessThan(1000);
    crew.resolveApproval(req.id, "deny");
    await crew.settle(runs);
  });
});
