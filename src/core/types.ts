export type ProviderId = "claude" | "codex" | "gemini" | "opencode" | "mock";

export type PermissionLevel = "read-only" | "workspace" | "full";

/** The CLI and model a run uses. */
export interface BotEngine {
  provider: ProviderId;
  model: string | null;
}

export interface Bot {
  id: string;
  handle: string;
  name: string;
  emoji: string;
  job: string;
  provider: ProviderId;
  model: string | null;
  permission: PermissionLevel;
  workspace: string;
  skills: string[];
  /** Used for a turn when the main provider reports a usage or rate limit, or is overloaded. */
  backup: BotEngine | null;
  createdAt: string;
}

export type ThreadKind = "dm" | "channel";

export interface Thread {
  id: string;
  kind: ThreadKind;
  name: string;
  botIds: string[];
  worktreePath?: string | null;
  worktreeBranch?: string | null;
  createdAt: string;
}

export type MessageRole = "user" | "bot" | "system";

export interface Message {
  id: string;
  threadId: string;
  role: MessageRole;
  botId: string | null;
  text: string;
  runId: string | null;
  createdAt: string;
}

export type RunStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export type ApprovalDecision = "allow" | "deny";
export type ApprovalStatus = "pending" | "allowed" | "denied" | "expired";

export interface ApprovalRequest {
  id: string;
  runId: string;
  threadId: string;
  botId: string;
  tool: string;
  /** The operation itself (command, path…), never the agent's description of it. */
  summary: string;
  /** The agent's own explanation, if it gave one. Untrusted text. */
  note: string | null;
  input: unknown;
  status: ApprovalStatus;
  createdAt: string;
  /** When an unanswered request is denied automatically. */
  expiresAt?: string;
  resolvedAt: string | null;
}

export interface Run {
  id: string;
  botId: string;
  threadId: string;
  messageId: string | null;
  routineId: string | null;
  status: RunStatus;
  sessionId: string | null;
  error: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  startedAt: string;
  endedAt: string | null;
  /** True when this run answered on the bot's backup engine after the main one hit a limit. */
  viaBackup?: boolean;
  /** What kind of failure `error` is, so the UI can offer sign-in help or a retry. */
  errorKind?: "auth" | "limit" | "missing" | "other" | null;
  /** Runtime hint: true while this run can accept mid-turn steering. */
  canSteer?: boolean;
}

export interface Routine {
  id: string;
  botId: string;
  threadId: string;
  name: string;
  schedule: string;
  prompt: string;
  enabled: boolean;
  lastRunAt: string | null;
  createdAt: string;
}

export interface Skill {
  name: string;
  description: string;
  body: string;
}

export type CrewEvent =
  | { type: "session"; sessionId: string }
  | { type: "text"; text: string; delta?: boolean }
  | { type: "tool"; id: string; name: string; input: unknown }
  | { type: "tool_result"; id: string; output: string; isError: boolean }
  | { type: "usage"; inputTokens?: number; outputTokens?: number; costUsd?: number }
  | { type: "steered"; text: string }
  | { type: "error"; message: string }
  | { type: "done"; text?: string };

export type BusEvent =
  | { type: "message.created"; message: Message }
  | { type: "message.updated"; message: Message }
  | { type: "run.updated"; run: Run }
  | { type: "run.event"; runId: string; event: CrewEvent }
  | { type: "approval.updated"; approval: ApprovalRequest }
  | { type: "routine.updated"; routine: Routine }
  | { type: "bot.updated"; bot: Bot }
  | { type: "thread.updated"; thread: Thread };
