import { useEffect } from "react";
import type {
  ApprovalDecision,
  ApprovalRequest,
  Bot,
  BusEvent,
  CreateBotPayload,
  CreateRoutinePayload,
  FileContent,
  FileEntry,
  MemoryResponse,
  Message,
  PrDetail,
  PrSummary,
  LibraryKind,
  LibraryListing,
  ProviderInfo,
  ReleaseNotes,
  RepoDiffSummary,
  RoutineView,
  Run,
  RunDetail,
  Skill,
  TerminalSnapshot,
  Thread,
  UpdateBotPayload,
  UpdateInfo,
  UpdateRoutinePayload,
  MessageSearchHit,
  MoreSearchResults,
  UsageSummary,
} from "./types";

const TOKEN_STORAGE_KEY = "crewbase.token";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function readStoredToken(): string | null {
  try {
    const val = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function saveToken(token: string | null): void {
  try {
    if (token && token.trim()) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token.trim());
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

/**
 * Reads `#token=XYZ` from location.hash on load, persists to localStorage under
 * `crewbase.token`, strips the hash from the URL, and returns the active token.
 */
export function bootstrapToken(): string | null {
  const hash = window.location.hash;
  if (hash && hash.length > 1) {
    const params = new URLSearchParams(hash.slice(1));
    const fromHash = params.get("token")?.trim();
    if (fromHash) {
      saveToken(fromHash);
      try {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      } catch {
        // Ignore history errors
      }
      return fromHash;
    }
  }
  return readStoredToken();
}

let activeToken: string | null = bootstrapToken();
let onUnauthorizedHandler: (() => void) | null = null;

export function getToken(): string | null {
  return activeToken;
}

export function setToken(token: string | null): void {
  activeToken = token && token.trim() ? token.trim() : null;
  saveToken(activeToken);
}

export function setOnUnauthorized(fn: (() => void) | null): void {
  onUnauthorizedHandler = fn;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  if (!token) {
    onUnauthorizedHandler?.();
    throw new ApiError(401, "Missing crewbase token");
  }

  const headers = new Headers(init.headers);
  headers.set("x-crewbase-token", token);
  if (init.body !== undefined && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  const res = await fetch(path, { ...init, headers });

  if (res.status === 401) {
    onUnauthorizedHandler?.();
    let msg = "Missing or wrong crewbase token";
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new ApiError(401, msg);
  }

  const contentType = res.headers.get("content-type") ?? "";
  let parsed: unknown = null;
  if (contentType.includes("application/json")) {
    try {
      parsed = await res.json();
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const errMsg =
      parsed && typeof parsed === "object" && "error" in parsed && typeof (parsed as { error?: unknown }).error === "string"
        ? (parsed as { error: string }).error
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, errMsg);
  }

  return parsed as T;
}

export const api = {
  getHealth: async (): Promise<{ ok: boolean; version: string }> => {
    const res = await fetch("/api/health");
    if (!res.ok) throw new ApiError(res.status, `Health check failed (${res.status})`);
    return (await res.json()) as { ok: boolean; version: string };
  },
  getProviders: () => request<ProviderInfo[]>("/api/providers"),
  searchMessages: (q: string) => request<MessageSearchHit[]>(`/api/search?q=${encodeURIComponent(q)}&limit=20`),
  searchMore: (q: string) => request<MoreSearchResults>(`/api/search/more?q=${encodeURIComponent(q)}`),
  getUpdate: (force = false) => request<UpdateInfo>(`/api/update${force ? "?force=1" : ""}`),
  getReleaseNotes: (version: string) =>
    request<ReleaseNotes>(`/api/update/notes?version=${encodeURIComponent(version)}`),
  getUsage: (days: number) =>
    request<UsageSummary>(`/api/usage?days=${days}&offset=${-new Date().getTimezoneOffset()}`),
  listLibrary: (filter: { botId?: string; kind?: LibraryKind; q?: string } = {}) => {
    const qs = new URLSearchParams();
    if (filter.botId) qs.set("bot", filter.botId);
    if (filter.kind) qs.set("kind", filter.kind);
    if (filter.q) qs.set("q", filter.q);
    return request<LibraryListing>(`/api/library${qs.toString() ? `?${qs}` : ""}`);
  },
  /** The file's bytes (the token travels in a header, so this can't be a plain link). */
  libraryFileBlob: async (botId: string, path: string): Promise<Blob> => {
    const token = getToken();
    if (!token) throw new ApiError(401, "Missing crewbase token");
    const res = await fetch(`/api/library/raw?bot=${encodeURIComponent(botId)}&path=${encodeURIComponent(path)}`, {
      headers: { "x-crewbase-token": token },
    });
    if (!res.ok) throw new ApiError(res.status, `Couldn't open that file (${res.status})`);
    return res.blob();
  },

  // Bots
  listBots: () => request<Bot[]>("/api/bots"),
  createBot: (payload: CreateBotPayload) =>
    request<Bot>("/api/bots", { method: "POST", body: JSON.stringify(payload) }),
  updateBot: (id: string, patch: UpdateBotPayload) =>
    request<Bot>(`/api/bots/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteBot: (id: string) =>
    request<{ ok: true }>(`/api/bots/${encodeURIComponent(id)}`, { method: "DELETE" }),
  getBotMemory: (id: string) =>
    request<MemoryResponse>(`/api/bots/${encodeURIComponent(id)}/memory`),
  saveBotMemory: (id: string, text: string) =>
    request<{ ok: true }>(`/api/bots/${encodeURIComponent(id)}/memory`, {
      method: "PUT",
      body: JSON.stringify({ text }),
    }),
  listBotRuns: (id: string) =>
    request<Run[]>(`/api/bots/${encodeURIComponent(id)}/runs`),

  // Threads
  listThreads: () => request<Thread[]>("/api/threads"),
  createSession: (botId: string, name?: string, opts?: { worktree?: boolean }) =>
    request<Thread>("/api/threads", {
      method: "POST",
      body: JSON.stringify({
        kind: "dm",
        botIds: [botId],
        ...(name?.trim() ? { name: name.trim() } : {}),
        ...(opts?.worktree ? { worktree: true } : {}),
      }),
    }),
  createChannel: (name: string, botIds: string[]) =>
    request<Thread>("/api/threads", {
      method: "POST",
      body: JSON.stringify({ name, botIds }),
    }),
  updateThread: (id: string, patch: { name?: string; botIds?: string[] }) =>
    request<Thread>(`/api/threads/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteThread: (id: string) =>
    request<{ ok: true }>(`/api/threads/${encodeURIComponent(id)}`, { method: "DELETE" }),
  listThreadMessages: (id: string, limit = 200) =>
    request<Message[]>(`/api/threads/${encodeURIComponent(id)}/messages?limit=${limit}`),
  postMessage: (threadId: string, text: string) =>
    request<{ message: Message }>(`/api/threads/${encodeURIComponent(threadId)}/messages`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  resetThread: (threadId: string) =>
    request<{ ok: true }>(`/api/threads/${encodeURIComponent(threadId)}/reset`, {
      method: "POST",
    }),
  listThreadRuns: (threadId: string) =>
    request<Run[]>(`/api/threads/${encodeURIComponent(threadId)}/runs`),

  // Runs
  getRun: (id: string) => request<RunDetail>(`/api/runs/${encodeURIComponent(id)}`),
  retryRun: (id: string) =>
    request<{ run: Run }>(`/api/runs/${encodeURIComponent(id)}/retry`, { method: "POST" }),
  cancelRun: (id: string) =>
    request<{ ok: boolean }>(`/api/runs/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
  steerRun: (id: string, text: string) =>
    request<{ ok: boolean; steered: boolean; message?: Message }>(
      `/api/runs/${encodeURIComponent(id)}/steer`,
      { method: "POST", body: JSON.stringify({ text }) },
    ),

  // Approvals
  listApprovals: (threadId?: string) =>
    request<ApprovalRequest[]>(
      threadId ? `/api/approvals?threadId=${encodeURIComponent(threadId)}` : "/api/approvals",
    ),
  resolveApproval: (id: string, decision: ApprovalDecision) =>
    request<ApprovalRequest>(`/api/approvals/${encodeURIComponent(id)}`, {
      method: "POST",
      body: JSON.stringify({ decision }),
    }),

  // Routines
  listRoutines: () => request<RoutineView[]>("/api/routines"),
  createRoutine: (payload: CreateRoutinePayload) =>
    request<RoutineView>("/api/routines", { method: "POST", body: JSON.stringify(payload) }),
  updateRoutine: (id: string, patch: UpdateRoutinePayload) =>
    request<RoutineView>(`/api/routines/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteRoutine: (id: string) =>
    request<{ ok: true }>(`/api/routines/${encodeURIComponent(id)}`, { method: "DELETE" }),
  runRoutineNow: (id: string) =>
    request<{ ok: true }>(`/api/routines/${encodeURIComponent(id)}/run`, { method: "POST" }),

  // Skills
  listSkills: () => request<Skill[]>("/api/skills"),
  getSkill: (name: string) => request<Skill>(`/api/skills/${encodeURIComponent(name)}`),
  saveSkill: (name: string, payload: { description: string; body: string }) =>
    request<Skill>(`/api/skills/${encodeURIComponent(name)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteSkill: (name: string) =>
    request<{ ok: true }>(`/api/skills/${encodeURIComponent(name)}`, { method: "DELETE" }),

  // Workspace (files, diff, PRs)
  listFiles: (cwd: string, path = "") =>
    request<{ root: string; dir: string; entries: FileEntry[] }>(
      `/api/workspace/files?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(path)}`,
    ),
  readFile: (cwd: string, path: string) =>
    request<FileContent>(
      `/api/workspace/file?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(path)}`,
    ),
  getDiffSummary: (cwd: string) =>
    request<RepoDiffSummary>(`/api/workspace/diff?cwd=${encodeURIComponent(cwd)}`),
  getFileDiff: (cwd: string, file?: string, staged = false) =>
    request<{ diff: string; truncated: boolean }>(
      `/api/workspace/diff?cwd=${encodeURIComponent(cwd)}&file=${encodeURIComponent(file ?? "")}&staged=${staged ? "1" : "0"}`,
    ),
  listPrs: (cwd: string, state: "open" | "closed" | "merged" | "all" = "open") =>
    request<{ available: boolean; repo?: string; error?: string; prs: PrSummary[] }>(
      `/api/workspace/prs?cwd=${encodeURIComponent(cwd)}&state=${state}`,
    ),
  getPrDetail: (cwd: string, prNumber: number) =>
    request<PrDetail>(
      `/api/workspace/prs/${prNumber}?cwd=${encodeURIComponent(cwd)}`,
    ),

  // Integrated terminals
  createTerminal: (cwd?: string) =>
    request<TerminalSnapshot>("/api/terminals", {
      method: "POST",
      body: JSON.stringify({ cwd }),
    }),
  getTerminal: (id: string) =>
    request<TerminalSnapshot>(`/api/terminals/${encodeURIComponent(id)}`),
  execTerminal: (id: string, command: string) =>
    request<TerminalSnapshot>(`/api/terminals/${encodeURIComponent(id)}/exec`, {
      method: "POST",
      body: JSON.stringify({ command }),
    }),
  sendTerminalInput: (id: string, data: string) =>
    request<{ ok: true }>(`/api/terminals/${encodeURIComponent(id)}/input`, {
      method: "POST",
      body: JSON.stringify({ data }),
    }),
  interruptTerminal: (id: string) =>
    request<{ ok: true }>(`/api/terminals/${encodeURIComponent(id)}/interrupt`, { method: "POST" }),
  clearTerminal: (id: string) =>
    request<{ ok: true }>(`/api/terminals/${encodeURIComponent(id)}/clear`, { method: "POST" }),
  closeTerminal: (id: string) =>
    request<{ ok: true }>(`/api/terminals/${encodeURIComponent(id)}`, { method: "DELETE" }),
  terminalStreamUrl: (id: string) => `/api/terminals/${encodeURIComponent(id)}/stream`,
};

export interface SseConnection {
  close(): void;
}

/**
 * Server-sent events over fetch, so the token travels in a header instead of the URL
 * (EventSource can't set headers). Reconnects with backoff until closed.
 */
export function openSse(
  url: string,
  handlers: {
    onEvent: (event: string, data: string) => void;
    onOpen?: () => void;
    onError?: (status: number | null) => void;
  },
): SseConnection {
  let closed = false;
  let controller: AbortController | null = null;
  let attempt = 0;

  const run = async () => {
    while (!closed) {
      controller = new AbortController();
      let status: number | null = null;
      try {
        const res = await fetch(url, {
          headers: { "x-crewbase-token": getToken() ?? "", accept: "text/event-stream" },
          signal: controller.signal,
        });
        status = res.status;
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        attempt = 0;
        handlers.onOpen?.();
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let split: number;
          while ((split = buffer.search(/\r?\n\r?\n/)) !== -1) {
            const block = buffer.slice(0, split);
            buffer = buffer.slice(split).replace(/^\r?\n\r?\n/, "");
            let event = "message";
            const data: string[] = [];
            for (const line of block.split(/\r?\n/)) {
              if (line.startsWith("event:")) event = line.slice(6).trim();
              else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
            }
            if (data.length) handlers.onEvent(event, data.join("\n"));
          }
        }
      } catch {
        // fall through to reconnect
      }
      if (closed) return;
      handlers.onError?.(status);
      if (status === 401 || status === 404) return;
      attempt++;
      await new Promise((r) => setTimeout(r, Math.min(10_000, 500 * 2 ** Math.min(attempt, 5))));
    }
  };
  void run();
  return {
    close() {
      closed = true;
      controller?.abort();
    },
  };
}

export type SseStatus = "connecting" | "connected" | "reconnecting" | "disconnected";

export function useCrewEvents(
  token: string | null,
  enabled: boolean,
  handlers: {
    onEvent: (event: BusEvent) => void;
    onStatus: (status: SseStatus) => void;
  },
): void {
  const { onEvent, onStatus } = handlers;

  useEffect(() => {
    if (!token || !enabled) {
      onStatus("disconnected");
      return;
    }

    onStatus("connecting");
    const conn = openSse("/api/events", {
      onOpen: () => onStatus("connected"),
      onError: () => onStatus("reconnecting"),
      onEvent: (event, data) => {
        if (event === "ready" || event === "ping") {
          onStatus("connected");
          return;
        }
        if (event !== "crew") return;
        try {
          onEvent(JSON.parse(data) as BusEvent);
        } catch {
          // Ignore malformed payloads
        }
      },
    });
    return () => conn.close();
  }, [token, enabled, onEvent, onStatus]);
}
