# T3 Code Parity Roadmap

Honest comparison of T3 Code capabilities against crewbase, plus the suggested order for closing the remaining gaps. This is a working engineering roadmap, not marketing copy.

Note: crewbase is an independent MIT project and is not affiliated with T3 Tools Inc.

## Feature Matrix

| Area | Feature | Status in crewbase | Notes |
|---|---|---|---|
| **Engine & CLIs** | Long-lived warm Claude Code process (`stream-json`) | **Have** | Persistent `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages`; idle timeout, warm cap, fallback to one-shot |
| **Engine & CLIs** | Long-lived Codex `app-server` (JSON-RPC stdio) | **Have** | Persistent `codex app-server` with `thread/start`, `thread/resume`, `turn/start`, token deltas, fallback to `codex exec` |
| **Engine & CLIs** | Gemini CLI & opencode support | **Have** | Headless one-shot JSON streams (`gemini -p -o stream-json`, `opencode run --format json`); not yet warm/ACP |
| **Engine & CLIs** | ACP / additional CLI drivers (Cursor, Kimi, Copilot, etc.) | **Missing** | Would add a shared stdio JSON-RPC ACP adapter |
| **Engine & CLIs** | Saved session resume across app restarts | **Have** | Persisted in SQLite `sessions` table; reused by both warm and one-shot paths |
| **Run Controls** | Stop active run & kill entire process group | **Have** | Kills detached process group (`SIGTERM` -> `SIGKILL`), cleans pending approvals |
| **Run Controls** | Queue follow-up messages while running | **Have** | Queued behind active run in `KeyedQueue`, individual queued runs cancellable |
| **Run Controls** | Mid-turn steer into running turn | **Have** | Native `turn/steer` for Codex (and mock); Claude/Gemini/opencode queue follow-ups instead |
| **Run Controls** | Inline Allow once / Deny approval prompts | **Have** | Wired for Claude (`can_use_tool` via `--permission-prompt-tool stdio`) and Codex (`requestApproval`) in `workspace` mode; unanswered/failed always deny |
| **Run Controls** | Structured `AskUserQuestion` / multi-choice prompts | **Missing** | Currently only binary Allow once / Deny approvals |
| **Workspace** | Split-pane workbench (Chat, Diff, Files, PRs, Terminal) | **Have** | Resizable binary split tree, presets, custom saved layouts |
| **Workspace** | Multiple sessions per bot + shared `#channels` | **Have** | Multiple DM sessions per bot, multi-bot channels with `@mention` hand-offs |
| **Workspace** | Per-thread git worktrees ("isolated copy") | **Have** | Opt-in per session (off by default); never deletes worktrees with uncommitted or unmerged work |
| **Workspace** | Git checkpoints & turn-level file revert | **Missing** | No automatic per-turn snapshots or rollback yet |
| **Workspace** | File/image attachments in composer | **Missing** | Text-only composer today |
| **UI Performance** | Batched streaming updates & isolated thread subscriptions | **Have** | rAF-batched SSE store updates; memoized message rows; root shell does not re-render per token |
| **UI Performance** | Windowed rendering for long threads (2,000+ msgs) | **Have** | Renders visible viewport + overscan (~30–40 rows instead of all messages) |
| **UI Performance** | Lazy-loaded panes & dialogs | **Have** | Diff, Files, PRs, Terminal, Inspector, Palette, Pages, and Dialogs split into async chunks |
| **Orchestration** | Persistent named bots, `MEMORY.md`, `SKILL.md`, cron routines | **Have** | Core crewbase features (not present in T3 Code) |
| **Orchestration** | Subagent tree / cross-thread delegation UI | **Missing** | Channels handle bot-to-bot hand-offs, but no parent/child subagent tree view |
| **Remote / Sync** | Remote machine / SSH / mobile companion | **Partial** | Telegram bridge for phones (pairing, approvals, routine results); no SSH or remote machine yet |

## Suggested Order for the Rest

1. **Structured user questions (`AskUserQuestion` / `requestUserInput`)**: Reuses the existing pending-request SSE + inline card pattern; unblocks interactive clarification mid-turn without widening permissions.
2. **File & image attachments in the composer**: High daily-driver impact; Claude `stream-json` and Codex `app-server` (`localImage`) both accept image inputs natively.
3. **Turn-level git checkpoints & revert**: Snapshot `HEAD` / tree before each turn in git workspaces (or worktrees) so a bad edit can be undone in one click.
4. **Warm ACP adapter (opencode / Gemini / additional CLIs)**: One shared stdio JSON-RPC ACP session driver brings warm reuse, steer/cancel, and approvals to `opencode acp` and other ACP-compatible CLIs.
5. **Interactive PTY terminal**: Upgrade the command-based integrated terminal to a real PTY (keeping zero-native-dep fallback where needed).
6. **Subagent visibility & thread-level cost/usage summaries** (per-bot and per-day usage is on the Usage page; per-thread summaries are still to do): Show nested tool/subagent runs cleanly inside the work log and inspector.
