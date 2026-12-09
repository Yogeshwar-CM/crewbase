import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Skill } from "../core/types.js";

export const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Parses a Claude-style SKILL.md: optional `---` frontmatter with name/description, then the body. */
export function parseSkill(fallbackName: string, raw: string): Skill {
  let body = raw;
  let name = fallbackName;
  let description = "";
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (match) {
    body = match[2];
    for (const line of match[1].split(/\r?\n/)) {
      const kv = line.match(/^(\w+):\s*(.*)$/);
      if (!kv) continue;
      const value = kv[2].trim().replace(/^["']|["']$/g, "");
      if (kv[1] === "name" && value) name = value;
      if (kv[1] === "description") description = value;
    }
  }
  if (!description) description = body.trim().split("\n").find((l) => l.trim() && !l.startsWith("#"))?.trim().slice(0, 160) ?? "";
  return { name, description, body: body.trim() };
}

export function renderSkill(skill: Skill): string {
  return `---\nname: ${skill.name}\ndescription: ${skill.description.replace(/\n/g, " ")}\n---\n\n${skill.body.trim()}\n`;
}

export class SkillLibrary {
  constructor(private dir: string) {}

  list(): Skill[] {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(join(this.dir, d.name, "SKILL.md")))
      .map((d) => this.get(d.name)!)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  get(name: string): Skill | undefined {
    if (!SKILL_NAME.test(name)) return undefined;
    const file = join(this.dir, name, "SKILL.md");
    if (!existsSync(file)) return undefined;
    return { ...parseSkill(name, readFileSync(file, "utf8")), name };
  }

  save(skill: Skill): Skill {
    if (!SKILL_NAME.test(skill.name)) throw new Error("Skill names use lowercase letters, digits and dashes (max 64).");
    mkdirSync(join(this.dir, skill.name), { recursive: true });
    writeFileSync(join(this.dir, skill.name, "SKILL.md"), renderSkill(skill));
    return skill;
  }

  delete(name: string): void {
    if (!SKILL_NAME.test(name)) return;
    rmSync(join(this.dir, name), { recursive: true, force: true });
  }
}

/** `/name rest of text` → { name, args } when the text starts with a slash command. */
export function parseSlashCommand(text: string): { name: string; args: string } | null {
  const match = text.trim().match(/^\/([a-z0-9][a-z0-9-]*)(?:\s+([\s\S]*))?$/);
  return match ? { name: match[1], args: (match[2] ?? "").trim() } : null;
}

export const STARTER_SKILLS: Skill[] = [
  {
    name: "daily-brief",
    description: "Summarize what changed since yesterday in the workspace and list the top 3 things to do next.",
    body: `# Daily brief

1. Look at what changed in your workspace since yesterday (git log --since=yesterday if it is a git repo, otherwise recently modified files).
2. Read your MEMORY.md for open threads and commitments.
3. Reply with:
   - **Changed**: 3-6 bullets
   - **Open loops**: anything waiting on someone
   - **Next 3**: the three most valuable next actions, each one line
Keep it under 200 words.`,
  },
  {
    name: "review",
    description: "Review the current diff or a named file for bugs, risky changes and missing tests.",
    body: `# Review

Review the target given in the arguments (default: \`git diff\` plus staged changes in the workspace).
Report findings as a list, most severe first. For each: file:line, the problem, and a concrete fix.
Skip style nits unless they hide a bug. End with a one-line verdict: ship / fix first / needs discussion.`,
  },
  {
    name: "research",
    description: "Research a question on the web and answer with sources.",
    body: `# Research

Research the question in the arguments. Use web search if your tools allow it.
Answer in under 250 words: the answer first, then key evidence as bullets, then a "Sources" list of URLs.
Say plainly what you could not verify.`,
  },
];
