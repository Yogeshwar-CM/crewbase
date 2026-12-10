/**
 * Runs tasks one at a time per key, with a global concurrency cap.
 * A bot answers one message per thread at a time; different bots run in parallel.
 */
export class KeyedQueue {
  private tails = new Map<string, Promise<void>>();
  private active = 0;
  private waiting: Array<() => void> = [];

  constructor(private limit: number) {}

  private async slot(): Promise<void> {
    if (this.active < this.limit) {
      this.active++;
      return;
    }
    // release() hands its slot straight to the waiter, so `active` stays counted.
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.active--;
  }

  push<T>(key: string, task: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve();
    const result = prev.then(async () => {
      await this.slot();
      try {
        return await task();
      } finally {
        this.release();
      }
    });
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    this.tails.set(key, tail);
    tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return result;
  }
}
