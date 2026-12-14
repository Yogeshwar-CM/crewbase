import { stringify } from "../providers/types.js";

const MAX_SUMMARY = 2000;

/**
 * What the approval card shows as the thing being approved. Always built from the operation itself, never from
 * text the agent wrote about it: an agent (or a page it read) could describe `rm -rf` as "list files".
 */
export function describeOperation(tool: string, input: unknown): string {
  const rec = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const command = Array.isArray(rec.command) ? rec.command.join(" ") : rec.command;
  for (const value of [command, rec.file_path, rec.path, rec.url]) {
    if (typeof value === "string" && value.trim()) return clip(value);
  }
  return Object.keys(rec).length ? clip(`${tool} ${stringify(rec)}`) : `${tool} (no details given)`;
}

/** Cuts the middle, so neither end of a long command can be pushed out of sight unnoticed. */
function clip(text: string): string {
  if (text.length <= MAX_SUMMARY) return text;
  const half = MAX_SUMMARY / 2;
  return `${text.slice(0, half)}\n[… ${text.length - MAX_SUMMARY} characters hidden, see Details …]\n${text.slice(-half)}`;
}

/** The agent's own explanation, shown separately and labelled as such. */
export function agentNote(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 500) : null;
}
