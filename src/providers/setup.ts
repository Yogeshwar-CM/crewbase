import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ProviderId } from "../core/types.js";

export type AuthStatus = "signed-in" | "signed-out" | "unknown";

/** How a run failed, so the UI can offer the right fix instead of raw stderr. */
export type FailureKind = "auth" | "limit" | "missing" | "other";

export interface ProviderSetup {
  /** Shell command that installs the CLI. */
  installCommand: string;
  /** Shell command that starts sign-in, run in the user's own terminal. */
  signInCommand: string;
  /** One sentence telling the user what to do after running it. */
  signInSteps: string;
  /** Where the CLI keeps a sign-in we can see without calling it. Not every CLI has one. */
  credentialFiles: (home: string) => string[];
  /** Env vars that, when set, mean the CLI can authenticate with an API key. */
  apiKeyEnv: string[];
}

export const SETUP: Record<Exclude<ProviderId, "mock">, ProviderSetup> = {
  claude: {
    installCommand: "npm i -g @anthropic-ai/claude-code",
    signInCommand: "claude",
    signInSteps: "Run it in a terminal, type /login, and finish signing in in the browser.",
    // On macOS the login lives in the Keychain, which we can't read, so a missing file there means "unknown".
    credentialFiles: (home) => [join(home, ".claude", ".credentials.json")],
    apiKeyEnv: ["ANTHROPIC_API_KEY"],
  },
  codex: {
    installCommand: "npm i -g @openai/codex",
    signInCommand: "codex login",
    signInSteps: "Run it in a terminal and finish signing in in the browser.",
    credentialFiles: (home) => [join(process.env.CODEX_HOME ?? join(home, ".codex"), "auth.json")],
    apiKeyEnv: ["OPENAI_API_KEY"],
  },
  gemini: {
    installCommand: "npm i -g @google/gemini-cli",
    signInCommand: "gemini",
    signInSteps: "Run it in a terminal and pick a sign-in method (Google account, API key or Vertex).",
    credentialFiles: (home) => [join(home, ".gemini", "oauth_creds.json")],
    apiKeyEnv: ["GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_GENAI_USE_VERTEXAI"],
  },
  opencode: {
    installCommand: "npm i -g opencode-ai",
    signInCommand: "opencode auth login",
    signInSteps: "Run it in a terminal and choose a provider to sign in to.",
    credentialFiles: (home) => [
      join(process.env.XDG_DATA_HOME ?? join(home, ".local", "share"), "opencode", "auth.json"),
    ],
    apiKeyEnv: [],
  },
};

/**
 * Best-effort sign-in status from what the CLI leaves on disk or in the environment.
 * It never calls the CLI (that can open a browser) and never reads the credentials.
 */
export function authStatus(id: ProviderId, opts: { home?: string; env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform } = {}): AuthStatus {
  if (id === "mock") return "signed-in";
  const setup = SETUP[id];
  const env = opts.env ?? process.env;
  const home = opts.home ?? homedir();
  if (setup.apiKeyEnv.some((k) => env[k]?.trim())) return "signed-in";
  if (setup.credentialFiles(home).some((f) => existsSync(f))) return "signed-in";
  // Claude Code on macOS keeps its login in the Keychain; opencode can sign in per provider elsewhere.
  if (id === "claude" && (opts.platform ?? process.platform) === "darwin") return "unknown";
  if (id === "opencode") return "unknown";
  return "signed-out";
}

const AUTH_PATTERNS = [
  /not (?:logged|signed) in/i,
  /please (?:log ?in|login|sign in|run [`'"]?\w+ (?:auth )?login)/i,
  /\/login\b/,
  /\bunauthori[sz]ed\b/i,
  /(?<![:\d.])\b401\b(?![:\d])/,
  /invalid (?:api[ _-]?key|x-api-key|bearer token|credentials)/i,
  /(?:oauth|access|auth(?:entication)?) token (?:has )?expired/i,
  /authentication (?:failed|required|error)/i,
  /no (?:valid )?credentials/i,
  /credentials? (?:not found|missing|expired)/i,
  /\bsession (?:has )?expired\b/i,
  /re-?authenticate/i,
];

const LIMIT_PATTERNS = [
  /usage limit/i,
  /rate[ _-]?limit/i,
  /too many requests/i,
  /(?<![:\d.])\b(?:429|529)\b(?![:\d])/,
  /hit (?:your|the) (?:usage |rate |session |weekly |daily )?limit/i,
  /limit (?:reached|exceeded)/i,
  /credit balance (?:is )?too low/i,
  /\boverloaded\b/i,
  /resource[_ ]exhausted/i,
];

/** Sorts a run's error into something the user can act on. */
export function classifyFailure(error: string | null | undefined): FailureKind {
  if (!error) return "other";
  if (/CLI not found|ENOENT|command not found/i.test(error)) return "missing";
  if (LIMIT_PATTERNS.some((p) => p.test(error))) return "limit";
  if (AUTH_PATTERNS.some((p) => p.test(error))) return "auth";
  return "other";
}
