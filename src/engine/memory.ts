import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const MEMORY_LIMIT = 12_000;

export function memoryFile(home: string): string {
  return join(home, "MEMORY.md");
}

export function ensureMemory(home: string, botName: string): string {
  const file = memoryFile(home);
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `# ${botName}'s memory\n\n<!-- Durable facts about the user, their projects and preferences. ${botName} keeps this file up to date. -->\n`);
  }
  return file;
}

export function readMemory(home: string): string {
  const file = memoryFile(home);
  if (!existsSync(file)) return "";
  const text = readFileSync(file, "utf8");
  if (text.length <= MEMORY_LIMIT) return text;
  return `${text.slice(0, MEMORY_LIMIT)}\n\n[memory truncated at ${MEMORY_LIMIT} characters; ask the bot to compact it]`;
}

export function writeMemory(home: string, text: string): void {
  mkdirSync(home, { recursive: true });
  writeFileSync(memoryFile(home), text);
}
