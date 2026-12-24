export type {
  ApprovalDecision,
  ApprovalRequest,
  ApprovalStatus,
  Bot,
  BusEvent,
  CrewEvent,
  Message,
  MessageRole,
  PermissionLevel,
  ProviderId,
  Routine,
  Run,
  RunStatus,
  Skill,
  Thread,
  ThreadKind,
} from "../../src/core/types";

import type { CrewEvent, ProviderId, Routine, Run } from "../../src/core/types";

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  installed: boolean;
  version: string | null;
  binary: string;
  hint: string;
  auth: "signed-in" | "signed-out" | "unknown";
  installCommand?: string;
  signInCommand?: string;
  signInSteps?: string;
}

export type RoutineView = Routine & { nextRunAt: string | null };

export type RunDetail = Run & { events: CrewEvent[] };

export interface MessageSearchHit {
  messageId: string;
  threadId: string;
  threadName: string;
  threadKind: "dm" | "channel";
  role: "user" | "bot";
  botId: string | null;
  snippet: string;
  createdAt: string;
}

/** A file whose name matched, inside a bot's folder. */
export interface FileSearchHit {
  root: string;
  path: string;
  name: string;
  botId: string;
  botName: string;
}

export interface MoreSearchResults {
  routines: RoutineView[];
  files: FileSearchHit[];
}

export interface MemoryResponse {
  path: string;
  text: string;
}

export interface CreateBotPayload {
  handle: string;
  name?: string;
  emoji?: string;
  job: string;
  provider: ProviderId;
  model?: string | null;
  permission?: "read-only" | "workspace" | "full";
  workspace?: string | null;
  skills?: string[];
  backup?: { provider: ProviderId; model?: string | null } | null;
}

export type UpdateBotPayload = Partial<Omit<CreateBotPayload, "handle">>;

export interface CreateRoutinePayload {
  botId: string;
  threadId?: string | null;
  name: string;
  schedule: string;
  prompt: string;
  enabled?: boolean;
}

export type UpdateRoutinePayload = Partial<CreateRoutinePayload>;

export interface Toast {
  id: string;
  message: string;
  tone: "error" | "success" | "info";
}

export type ActiveView =
  | { kind: "thread"; threadId: string }
  | { kind: "routines" }
  | { kind: "skills" }
  | { kind: "settings" }
  | { kind: "usage" }
  | { kind: "library" }
  | { kind: "empty" };

export interface FileEntry {
  name: string;
  path: string;
  kind: "file" | "dir";
  size?: number;
}

export interface FileContent {
  path: string;
  name: string;
  size: number;
  binary: boolean;
  truncated: boolean;
  language: string;
  content: string;
}

export interface DiffFileEntry {
  path: string;
  status: "modified" | "added" | "deleted" | "renamed" | "untracked";
  staged: boolean;
  unstaged: boolean;
  additions: number;
  deletions: number;
}

export interface RepoDiffSummary {
  isGitRepo: boolean;
  root: string;
  branch: string;
  files: DiffFileEntry[];
  totalAdditions: number;
  totalDeletions: number;
}

export interface PrSummary {
  number: number;
  title: string;
  state: string;
  isDraft: boolean;
  author: string;
  headRefName: string;
  baseRefName: string;
  updatedAt: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  reviewDecision: string;
  url: string;
  labels: { name: string; color: string }[];
  checksState: "pass" | "fail" | "pending" | "none";
}

export interface PrDetail extends PrSummary {
  body: string;
  comments: { author: string; body: string; createdAt: string }[];
  checks: { name: string; status: string; conclusion: string; url: string }[];
  diff: string;
}

export interface TerminalChunk {
  seq: number;
  kind: "cmd" | "stdout" | "stderr" | "system";
  text: string;
  ts: string;
}

export interface TerminalSnapshot {
  id: string;
  cwd: string;
  running: boolean;
  lastExitCode: number | null;
  chunks: TerminalChunk[];
}

/** GET /api/update */
export interface UpdateInfo {
  current: string;
  latest: string | null;
  newer: boolean;
  url: string | null;
  notes: string | null;
  publishedAt: string | null;
  checkedAt: string;
  disabled?: boolean;
  error?: string;
}

/** GET /api/update/notes */
export interface ReleaseNotes {
  version: string;
  url: string;
  notes: string;
  publishedAt: string | null;
}

export interface WhatsNew {
  /** "update": a newer release is out. "updated": shown once after moving to a new version. */
  mode: "update" | "updated";
  version: string;
  url: string | null;
  notes: string;
}

// ---- Usage (GET /api/usage) -------------------------------------------------

export interface UsageCounts {
  runs: number;
  succeeded: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  /** What the CLIs reported. On subscription plans this is usually an API-price estimate, not a charge. */
  costUsd: number;
  costedRuns: number;
}

export interface UsageSummary {
  since: string;
  until: string;
  days: number;
  totals: UsageCounts & { messages: number; activeBots: number; routineRuns: number };
  daily: (UsageCounts & { date: string })[];
  byBot: (UsageCounts & { botId: string; handle: string; name: string })[];
  byModel: (UsageCounts & { provider: string; model: string | null })[];
}

// ---- Library (GET /api/library) ---------------------------------------------

export type LibraryKind = "image" | "document" | "code" | "spreadsheet" | "media" | "other";

export interface LibraryItem {
  id: string;
  botId: string;
  path: string;
  name: string;
  kind: LibraryKind;
  size: number;
  modifiedAt: string;
  source: { runId: string; threadId: string; messageId: string | null; at: string } | null;
}

export interface LibraryListing {
  items: LibraryItem[];
  counts: { kinds: Record<LibraryKind, number>; bots: Record<string, number>; total: number };
  truncated: boolean;
}

