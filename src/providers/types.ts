import type { CrewEvent, PermissionLevel, ProviderId } from "../core/types.js";

export interface RunSpec {
  prompt: string;
  systemPrompt: string;
  cwd: string;
  model: string | null;
  permission: PermissionLevel;
  sessionId: string | null;
  extraDirs: string[];
}

export interface Command {
  cmd: string;
  args: string[];
  env?: Record<string, string>;
}

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  installed: boolean;
  version: string | null;
  binary: string;
  hint: string;
  /** Best guess from files and env vars; "unknown" when the CLI keeps its login somewhere we can't see. */
  auth: "signed-in" | "signed-out" | "unknown";
  /** Shell commands for the user's own terminal. Absent for the built-in demo agent. */
  installCommand?: string;
  signInCommand?: string;
  signInSteps?: string;
}

/**
 * A provider adapter turns a RunSpec into a CLI invocation and turns each
 * line of that CLI's JSON output into normalized CrewEvents.
 */
export interface Provider {
  id: ProviderId;
  label: string;
  binary: string;
  installHint: string;
  versionArgs: string[];
  command(spec: RunSpec): Command;
  /** A fresh parser per run, so adapters can keep per-run state. */
  createParser(): (line: string) => CrewEvent[];
}

export function parseJsonLine(line: string): Record<string, any> | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

export function stringify(value: unknown): string {
  if (typeof value === "string") return value;
  if (value == null) return "";
  if (Array.isArray(value)) {
    return value
      .map((part) => (typeof part === "string" ? part : typeof part?.text === "string" ? part.text : JSON.stringify(part)))
      .join("\n");
  }
  return JSON.stringify(value);
}

/** Providers without a system-prompt flag get the system prompt prepended. */
export function inlineSystemPrompt(spec: RunSpec): string {
  if (!spec.systemPrompt || spec.sessionId) return spec.prompt;
  return `${spec.systemPrompt}\n\n---\n\n${spec.prompt}`;
}
