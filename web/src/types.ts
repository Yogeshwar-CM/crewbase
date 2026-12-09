export type {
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
}

export type RoutineView = Routine & { nextRunAt: string | null };

export type RunDetail = Run & { events: CrewEvent[] };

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
  | { kind: "empty" };
