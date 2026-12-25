import type { ComponentType } from "react";
import {
  FilePenLine,
  FileText,
  Globe,
  ListTodo,
  Plug,
  Search,
  Terminal,
  Wrench,
} from "lucide-react";
import type { ToolCallItem } from "../../utils";
import { truncate } from "../../utils";

export type ToolCategory =
  | "command"
  | "edit"
  | "read"
  | "search"
  | "fetch"
  | "todo"
  | "mcp"
  | "other";

export type LucideIconComponent = ComponentType<{
  size?: number;
  strokeWidth?: number;
  className?: string;
}>;

const COMMAND_NAMES = new Set([
  "bash",
  "shell",
  "sh",
  "zsh",
  "exec",
  "terminal",
  "run_command",
  "run_shell_command",
  "execute_command",
  "command_execution",
  "run_terminal_cmd",
]);

const EDIT_NAMES = new Set([
  "edit",
  "write",
  "multiedit",
  "multi_edit",
  "apply_patch",
  "write_file",
  "edit_file",
  "create_file",
  "replace",
  "str_replace",
  "str_replace_editor",
  "notebookedit",
  "notebook_edit",
  "file_change",
  "patch",
  "replace_file_content",
  "write_to_file",
]);

const READ_NAMES = new Set([
  "read",
  "read_file",
  "read_memory",
  "view_file",
  "open_file",
  "cat",
  "read_many_files",
  "list_dir",
  "list_directory",
  "ls",
  "glob_read",
]);

const SEARCH_NAMES = new Set([
  "grep",
  "glob",
  "search",
  "web_search",
  "websearch",
  "google_web_search",
  "find_files",
  "search_files",
  "ripgrep",
  "rg",
  "find",
  "codebase_search",
  "grep_search",
  "find_by_name",
]);

const FETCH_NAMES = new Set([
  "webfetch",
  "web_fetch",
  "fetch",
  "http_get",
  "curl",
  "browse",
  "read_url",
]);

const TODO_NAMES = new Set([
  "todowrite",
  "todo_write",
  "todoread",
  "todo",
  "update_plan",
  "write_todos",
]);

export function classifyTool(rawName: string): ToolCategory {
  const trimmed = rawName.trim();
  const lower = trimmed.toLowerCase();

  // MCP tool names: Codex emits `server.tool`, Claude emits `mcp__server__tool`
  if (lower.startsWith("mcp__") || lower.startsWith("mcp:") || trimmed.includes(".")) {
    return "mcp";
  }
  if (COMMAND_NAMES.has(lower)) return "command";
  if (EDIT_NAMES.has(lower)) return "edit";
  if (READ_NAMES.has(lower)) return "read";
  if (SEARCH_NAMES.has(lower)) return "search";
  if (FETCH_NAMES.has(lower)) return "fetch";
  if (TODO_NAMES.has(lower)) return "todo";

  // Fuzzy prefix/substring fallbacks across providers
  if (lower.includes("bash") || lower.includes("shell") || lower.includes("command")) {
    return "command";
  }
  if (
    lower.includes("patch") ||
    lower.includes("write") ||
    lower.includes("edit")
  ) {
    if (lower.includes("todo")) return "todo";
    return "edit";
  }
  if (lower.startsWith("read") || lower.includes("read_file") || lower.includes("view_file")) {
    return "read";
  }
  if (lower.includes("search") || lower.includes("grep") || lower.includes("glob")) {
    return "search";
  }
  if (lower.includes("fetch") || lower.includes("url")) {
    return "fetch";
  }
  if (lower.includes("todo") || lower.includes("plan")) {
    return "todo";
  }

  return "other";
}

export function getToolIcon(category: ToolCategory): LucideIconComponent {
  switch (category) {
    case "command":
      return Terminal;
    case "edit":
      return FilePenLine;
    case "read":
      return FileText;
    case "search":
      return Search;
    case "fetch":
      return Globe;
    case "todo":
      return ListTodo;
    case "mcp":
      return Plug;
    case "other":
      return Wrench;
  }
}

export function formatToolSummaryLine(name: string, input: unknown, fallback = ""): string {
  if (input == null) return fallback;
  if (typeof input === "string") {
    const firstLine = input.split(/\r?\n/).find((l) => l.trim()) ?? input;
    return truncate(firstLine.replace(/\s+/g, " ").trim(), 96);
  }
  if (typeof input === "object" && !Array.isArray(input)) {
    const obj = input as Record<string, unknown>;

    // TodoWrite special handling
    if (Array.isArray(obj.todos)) {
      const count = obj.todos.length;
      const inProgress = obj.todos.find(
        (t) => t && typeof t === "object" && (t as { status?: string }).status === "in_progress",
      ) as { content?: string; activeForm?: string } | undefined;
      if (inProgress?.activeForm || inProgress?.content) {
        return truncate(`${inProgress.activeForm ?? inProgress.content} (${count})`, 96);
      }
      return `${count} ${count === 1 ? "task" : "tasks"}`;
    }

    // Codex file_change emits { files: "edit src/a.ts\nadd src/b.ts" }
    if (typeof obj.files === "string" && obj.files.trim()) {
      const lines = obj.files
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 1) return truncate(lines[0], 96);
      if (lines.length > 1) return truncate(`${lines[0]} (+${lines.length - 1} more)`, 96);
    }

    const preferredKeys = [
      "command",
      "cmd",
      "file_path",
      "path",
      "file",
      "target_file",
      "pattern",
      "query",
      "url",
      "glob",
      "prompt",
      "description",
      "name",
    ];
    for (const k of preferredKeys) {
      const val = obj[k];
      if (typeof val === "string" && val.trim()) {
        const firstLine = val.split(/\r?\n/).find((l) => l.trim()) ?? val;
        return truncate(firstLine.replace(/\s+/g, " ").trim(), 96);
      }
    }

    // For apply_patch / raw patch string
    if (typeof obj.patch === "string" && obj.patch.trim()) {
      const fileMatch = obj.patch.match(/(?:\*\*\* (?:Update|Add|Delete) File:|\+\+\+ b\/)\s*([^\n]+)/);
      if (fileMatch?.[1]) return truncate(fileMatch[1].trim(), 96);
    }

    const entries = Object.entries(obj)
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .slice(0, 2)
      .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`);
    if (entries.length > 0) {
      return truncate(entries.join(" "), 96);
    }
  }

  try {
    const str = JSON.stringify(input);
    if (str && str !== "{}") return truncate(str, 96);
  } catch {
    // ignore
  }
  return fallback || (classifyTool(name) === "todo" ? "Updated tasks" : "");
}

export function buildWorkLogSummary(calls: ToolCallItem[]): string {
  if (calls.length === 0) return "";

  const counts: Record<ToolCategory, number> = {
    command: 0,
    edit: 0,
    read: 0,
    search: 0,
    fetch: 0,
    todo: 0,
    mcp: 0,
    other: 0,
  };

  for (const call of calls) {
    const cat = classifyTool(call.name);
    counts[cat]++;
  }

  const parts: string[] = [];
  if (counts.command > 0) {
    parts.push(`Ran ${counts.command} ${counts.command === 1 ? "command" : "commands"}`);
  }
  if (counts.edit > 0) {
    parts.push(`Edited ${counts.edit} ${counts.edit === 1 ? "file" : "files"}`);
  }
  if (counts.read > 0) {
    parts.push(`Read ${counts.read} ${counts.read === 1 ? "file" : "files"}`);
  }
  if (counts.search > 0) {
    parts.push(`Ran ${counts.search} ${counts.search === 1 ? "search" : "searches"}`);
  }
  if (counts.fetch > 0) {
    parts.push(`Fetched ${counts.fetch} ${counts.fetch === 1 ? "page" : "pages"}`);
  }
  if (counts.mcp > 0) {
    parts.push(`Called ${counts.mcp} MCP ${counts.mcp === 1 ? "tool" : "tools"}`);
  }
  if (counts.todo > 0) {
    parts.push(
      counts.todo === 1 ? "Updated tasks" : `Updated tasks (${counts.todo})`,
    );
  }
  if (counts.other > 0) {
    parts.push(`${counts.other} tool ${counts.other === 1 ? "call" : "calls"}`);
  }

  return parts.join(" · ");
}

export function formatToolPayload(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function baseName(p: string): string {
  const parts = p.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

/** A present-tense line for what a tool call is doing, for status rows: "Running npm test". */
export function describeStep(name: string, input: unknown): string {
  const category = classifyTool(name);
  const detail = formatToolSummaryLine(name, input, "");
  const obj = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const path = [obj.file_path, obj.path, obj.file, obj.target_file].find((v) => typeof v === "string") as string | undefined;
  switch (category) {
    case "command":
      return detail ? `Running ${truncate(detail.replace(/^\$\s*/, ""), 48)}` : "Running a command";
    case "edit":
      if (path && /^write$/i.test(name) && typeof obj.content === "string") return `Writing ${baseName(path)}`;
      return path ? `Editing ${baseName(path)}` : detail ? `Editing ${truncate(baseName(detail.replace(/^(edit|add|update|delete)\s+/i, "")), 40)}` : "Editing files";
    case "read":
      return path ? `Reading ${baseName(path)}` : "Reading files";
    case "search":
      return detail ? `Searching for ${truncate(detail, 40)}` : "Searching the code";
    case "fetch":
      return "Reading the web";
    case "todo":
      return detail || "Planning";
    case "mcp":
      return `Using ${truncate(name.replace(/^mcp__/, "").replace(/__/g, " · "), 40)}`;
    default:
      return detail ? truncate(`${name}: ${detail}`, 52) : name;
  }
}
