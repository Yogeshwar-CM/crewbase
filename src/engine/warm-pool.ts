import type { ProviderId } from "../core/types.js";
import type { Provider, RunSpec } from "../providers/types.js";
import { startRun, type RunHandle, type RunResult } from "./runner.js";
import { ClaudeWarmSession } from "./warm-claude.js";
import { CodexWarmSession } from "./warm-codex.js";
import { MockWarmSession } from "./warm-mock.js";
import {
  WarmTransportError,
  warmConfigKey,
  type WarmBinaries,
  type WarmPoolOptions,
  type WarmRunHandle,
  type WarmSession,
  type WarmTurnOptions,
} from "./warm-types.js";

const WARM_PROVIDERS = new Set<ProviderId>(["claude", "codex", "mock"]);

export function supportsWarmProvider(id: ProviderId): boolean {
  return WARM_PROVIDERS.has(id);
}

/**
 * Manages long-lived CLI processes keyed by `${botId}:${threadId}`.
 * Enforces an idle timeout, a cap on warm processes (LRU eviction of idle sessions),
 * clean process-group shutdown, and automatic fallback to one-process-per-message
 * (`startRun`) if the warm path fails or crashes.
 */
export class WarmSessionPool {
  private sessions = new Map<string, WarmSession>();
  private idleTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private idleTimeoutMs: number;
  private maxWarmSessions: number;
  private enabled: boolean;
  private binaries: WarmBinaries;
  private exitHandler: () => void;

  constructor(options: WarmPoolOptions = {}) {
    this.idleTimeoutMs = options.idleTimeoutMs ?? 5 * 60_000;
    this.maxWarmSessions = Math.max(1, options.maxWarmSessions ?? 6);
    this.enabled = options.enabled ?? true;
    this.binaries = options.binaries ?? {};
    this.exitHandler = () => this.closeAll();
    process.once("exit", this.exitHandler);
  }

  /** Number of currently alive warm sessions. */
  get size(): number {
    return this.sessions.size;
  }

  getPid(key: string): number | undefined {
    return this.sessions.get(key)?.pid;
  }

  has(key: string): boolean {
    const s = this.sessions.get(key);
    return Boolean(s && s.alive);
  }

  private clearIdleTimer(key: string): void {
    const t = this.idleTimers.get(key);
    if (t) {
      clearTimeout(t);
      this.idleTimers.delete(key);
    }
  }

  private scheduleIdleTimer(key: string, session: WarmSession): void {
    this.clearIdleTimer(key);
    if (!session.alive || this.idleTimeoutMs <= 0) return;
    const t = setTimeout(() => {
      const current = this.sessions.get(key);
      if (current === session && !current.busy) {
        this.evictKey(key, "idle");
      }
    }, this.idleTimeoutMs);
    t.unref();
    this.idleTimers.set(key, t);
  }

  private evictKey(key: string, reason: string): void {
    this.clearIdleTimer(key);
    const session = this.sessions.get(key);
    if (!session) return;
    this.sessions.delete(key);
    session.close(reason);
  }

  /** Evicts least-recently-used idle sessions until there is room for a new warm process. */
  private ensureCapacity(): boolean {
    while (this.sessions.size >= this.maxWarmSessions) {
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      for (const [k, s] of this.sessions) {
        if (!s.busy && s.lastUsedAt < oldestTime) {
          oldestTime = s.lastUsedAt;
          oldestKey = k;
        }
      }
      if (!oldestKey) {
        // Every warm slot is actively running; caller falls back to one-shot so we never exceed cap.
        return false;
      }
      this.evictKey(oldestKey, "capacity");
    }
    return true;
  }

  private spawnSession(key: string, configKey: string, provider: Provider, spec: RunSpec): WarmSession | null {
    const onDead = () => {
      if (this.sessions.get(key) === session) {
        this.clearIdleTimer(key);
        this.sessions.delete(key);
      }
    };
    let session: WarmSession;
    if (provider.id === "claude") {
      session = new ClaudeWarmSession(key, configKey, spec, onDead, this.binaries.claude);
    } else if (provider.id === "codex") {
      session = new CodexWarmSession(key, configKey, spec, onDead, this.binaries.codex);
    } else if (provider.id === "mock") {
      session = new MockWarmSession(key, configKey, spec, onDead);
    } else {
      return null;
    }
    this.sessions.set(key, session);
    return session;
  }

  /**
   * Starts a turn using a warm process when supported and available; automatically
   * falls back to the one-process-per-message `startRun` path if the warm transport
   * crashes or fails to initialize.
   */
  run(key: string, provider: Provider, spec: RunSpec, options: WarmTurnOptions = {}): WarmRunHandle {
    if (!this.enabled || !supportsWarmProvider(provider.id)) {
      const h = startRun(provider, spec, options);
      return { warm: false, canSteer: false, cancel: () => h.cancel(), done: h.done };
    }

    const cfgKey = warmConfigKey(provider.id, spec);
    let session = this.sessions.get(key);
    if (session && (!session.alive || session.configKey !== cfgKey || session.busy)) {
      if (!session.busy) {
        this.evictKey(key, "config-changed");
        session = undefined;
      } else {
        // Session already busy (unexpected under KeyedQueue); use one-shot safely.
        const h = startRun(provider, spec, options);
        return { warm: false, canSteer: false, cancel: () => h.cancel(), done: h.done };
      }
    }

    if (!session) {
      if (!this.ensureCapacity()) {
        const h = startRun(provider, spec, options);
        return { warm: false, canSteer: false, cancel: () => h.cancel(), done: h.done };
      }
      session = this.spawnSession(key, cfgKey, provider, spec) ?? undefined;
    }

    if (!session) {
      const h = startRun(provider, spec, options);
      return { warm: false, canSteer: false, cancel: () => h.cancel(), done: h.done };
    }

    this.clearIdleTimer(key);
    const activeSession = session;
    // Once the agent has produced output or used a tool, repeating the prompt could repeat its side effects.
    let started = false;
    const warmHandle = activeSession.runTurn(spec, {
      ...options,
      onEvent: (event) => {
        if (event.type === "text" || event.type === "tool" || event.type === "tool_result") started = true;
        options.onEvent?.(event);
      },
    });
    let fallbackHandle: RunHandle | null = null;
    let cancelled = false;

    const done: Promise<RunResult> = warmHandle.done
      .then((res) => {
        if (activeSession.alive && !cancelled) {
          this.scheduleIdleTimer(key, activeSession);
        }
        return res;
      })
      .catch(async (err) => {
        // Destroy broken warm process before deciding whether to fall back.
        if (this.sessions.get(key) === activeSession) {
          this.evictKey(key, "crash");
        } else {
          activeSession.close("crash");
        }

        if (cancelled) {
          return {
            ok: false,
            cancelled: true,
            text: "",
            sessionId: spec.sessionId,
            error: null,
            usage: {},
          };
        }

        if (err instanceof WarmTransportError && started) {
          return {
            ok: false,
            cancelled: false,
            text: "",
            sessionId: spec.sessionId,
            error: `The agent stopped unexpectedly, so this message was not repeated automatically. ${err.message}`,
            usage: {},
          };
        }

        if (err instanceof WarmTransportError) {
          // Automatic fallback to proven one-process-per-message path.
          options.onFallback?.();
          fallbackHandle = startRun(provider, spec, options);
          return fallbackHandle.done;
        }
        throw err;
      });

    return {
      warm: true,
      canSteer: activeSession.canSteer,
      steer: warmHandle.steer
        ? (text: string) => {
            if (fallbackHandle || cancelled) return Promise.resolve(false);
            return warmHandle.steer!(text);
          }
        : undefined,
      cancel: () => {
        cancelled = true;
        if (fallbackHandle) {
          fallbackHandle.cancel();
        } else {
          warmHandle.cancel();
        }
      },
      done,
    };
  }

  closeKey(key: string): void {
    this.evictKey(key, "closed");
  }

  /** With `idleOnly`, a running turn finishes first; its changed config key recycles the process on the next turn. */
  closeByBot(botId: string, opts: { idleOnly?: boolean } = {}): void {
    const prefix = `${botId}:`;
    for (const [key, session] of [...this.sessions]) {
      if (!key.startsWith(prefix) || (opts.idleOnly && session.busy)) continue;
      this.evictKey(key, "bot-changed");
    }
  }

  closeByThread(threadId: string): void {
    const suffix = `:${threadId}`;
    for (const key of [...this.sessions.keys()]) {
      if (key.endsWith(suffix)) this.evictKey(key, "thread-changed");
    }
  }

  closeAll(): void {
    process.off("exit", this.exitHandler);
    for (const key of [...this.sessions.keys()]) {
      this.evictKey(key, "shutdown");
    }
  }
}
