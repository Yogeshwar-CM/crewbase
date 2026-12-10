import { describe, expect, it } from "vitest";
import { KeyedQueue } from "../src/engine/queue.js";

describe("KeyedQueue", () => {
  it("never runs more tasks than the limit, even when a slot frees mid-tick", async () => {
    for (let ticks = 0; ticks < 4; ticks++) {
      const q = new KeyedQueue(1);
      let running = 0;
      let max = 0;
      const track = (p: Promise<unknown>) => async () => {
        running++;
        max = Math.max(max, running);
        try {
          await p;
        } finally {
          running--;
        }
      };
      let resolveA!: () => void;
      const a = q.push("a", track(new Promise<void>((r) => (resolveA = r))));
      const b = q.push("b", track(new Promise((r) => setTimeout(r, 20))));
      await new Promise((r) => setTimeout(r, 10));
      resolveA();
      for (let i = 0; i < ticks; i++) await Promise.resolve();
      const c = q.push("c", track(new Promise((r) => setTimeout(r, 20))));
      await Promise.all([a, b, c]);
      expect(max).toBe(1);
    }
  });

  it("runs tasks for the same key in order", async () => {
    const q = new KeyedQueue(4);
    const order: number[] = [];
    await Promise.all(
      [30, 10, 0].map((ms, i) => q.push("k", () => new Promise<void>((r) => setTimeout(() => (order.push(i), r()), ms)))),
    );
    expect(order).toEqual([0, 1, 2]);
  });
});
