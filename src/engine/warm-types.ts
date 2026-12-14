import { createHash } from "node:crypto";
import type { ProviderId } from "../core/types.js";
import type { RunSpec } from "../providers/types.js";
import type { RunHandle, RunOptions } from "./runner.js";

export interface WarmApprovalRequest {
  id: string;
  tool: string;
  summary: string;
  note?: string | null;
  input: unknown;
}

export interface WarmTurnOptions extends RunOptions {
  /** Called when a CLI asks for tool/command approval. Unhandled/rejected/timeout MUST deny. */
  onApproval?: (req: WarmApprovalRequest) => Promise<"allow" | "deny">;
  /** Called if the warm session crashes and the pool falls back to one-shot `startRun`. */
  onFallback?: () => void;
}

export interface WarmRunHandle extends RunHandle {
  readonly warm: boolean;
  readonly canSteer: boolean;
  steer?(text: string): Promise<boolean>;
}

/**
 * Thrown (or attached to a failed turn) when the warm transport itself fails or
 * crashes before completing a turn, signalling the pool to fall back to the
 * one-process-per-message runner.
 */
export class WarmTransportError extends Error {
  constructor(
    message: string,
    public readonly hasEmittedText = false,
  ) {
    super(message);
    this.name = "WarmTransportError";
  }
}

export interface WarmSession {
  readonly key: string;
  readonly configKey: string;
  readonly providerId: ProviderId;
  readonly pid: number | undefined;
  readonly alive: boolean;
  readonly busy: boolean;
  readonly canSteer: boolean;
  lastUsedAt: number;
  runTurn(spec: RunSpec, options: WarmTurnOptions): WarmRunHandle;
  close(reason?: string): void;
}

export interface WarmBinaries {
  claude?: { cmd: string; extraArgs?: string[] };
  codex?: { cmd: string; extraArgs?: string[] };
}

export interface WarmPoolOptions {
  /** Idle timeout in ms before closing an unused warm process. Default: 5 minutes. */
  idleTimeoutMs?: number;
  /** Maximum number of concurrent warm processes kept alive. Default: 6. */
  maxWarmSessions?: number;
  /** Disable warm sessions completely (always use one-shot runner). */
  enabled?: boolean;
  /** Optional binary overrides for deterministic tests. */
  binaries?: WarmBinaries;
}

/**
 * Fingerprint of everything baked into a warm process at spawn time.
 * If any of these change (e.g. bot permission, model, workspace, or system prompt),
 * the old warm process is recycled and a new one resumes the saved sessionId.
 */
export function warmConfigKey(providerId: ProviderId, spec: RunSpec): string {
  const sysHash = createHash("sha256").update(spec.systemPrompt).digest("hex").slice(0, 16);
  return JSON.stringify({
    providerId,
    cwd: spec.cwd,
    model: spec.model ?? null,
    permission: spec.permission,
    extraDirs: [...spec.extraDirs].sort(),
    sysHash,
  });
}
