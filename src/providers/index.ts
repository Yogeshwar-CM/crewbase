import { execFile } from "node:child_process";
import type { ProviderId } from "../core/types.js";
import { claude } from "./claude.js";
import { codex } from "./codex.js";
import { gemini } from "./gemini.js";
import { mock } from "./mock.js";
import { opencode } from "./opencode.js";
import { authStatus, SETUP } from "./setup.js";
import type { Provider, ProviderInfo } from "./types.js";

export const PROVIDERS: Record<ProviderId, Provider> = { claude, codex, gemini, opencode, mock };

export const REAL_PROVIDERS: ProviderId[] = ["claude", "codex", "gemini", "opencode"];

export function getProvider(id: string): Provider {
  const provider = PROVIDERS[id as ProviderId];
  if (!provider) throw new Error(`Unknown provider "${id}". Use one of: ${Object.keys(PROVIDERS).join(", ")}`);
  return provider;
}

function version(binary: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(binary, args, { timeout: 8000 }, (error, stdout) => {
      if (error) return resolve(null);
      resolve(stdout.trim().split("\n")[0] || "unknown");
    });
  });
}

export async function detectProviders(includeMock = true): Promise<ProviderInfo[]> {
  const ids: ProviderId[] = includeMock ? [...REAL_PROVIDERS, "mock"] : REAL_PROVIDERS;
  return Promise.all(
    ids.map(async (id) => {
      const p = PROVIDERS[id];
      const v = id === "mock" ? "built-in" : await version(p.binary, p.versionArgs);
      const setup = id === "mock" ? undefined : SETUP[id];
      return {
        id,
        label: p.label,
        installed: v !== null,
        version: v,
        binary: p.binary,
        hint: p.installHint,
        auth: v === null ? "signed-out" : authStatus(id),
        installCommand: setup?.installCommand,
        signInCommand: setup?.signInCommand,
        signInSteps: setup?.signInSteps,
      };
    }),
  );
}

export type { Provider, ProviderInfo, RunSpec } from "./types.js";
export { authStatus, classifyFailure, SETUP, type AuthStatus, type FailureKind } from "./setup.js";
