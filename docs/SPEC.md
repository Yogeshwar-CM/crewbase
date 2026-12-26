# crewbase — spec (v0.1)

> **Historical.** This is the v0.1 plan, kept for reference. The README and the code describe Crewbase as it is now.

> Your AI crew, on the subscriptions you already pay for.

crewbase is an open-source, local-first alternative to hosted "AI teammate" products
(Grok Bot and friends). You create persistent, named bots — each with a job, its own
memory, skills and scheduled routines — and they run on the agent CLIs you already
have installed and logged into: **Claude Code, Codex, Gemini CLI, opencode**.
No API keys, no cloud, no new subscription.

## Goals (v0.1)

1. `npx crewbase` → local server on 127.0.0.1 + web dashboard opens in the browser.
2. **Bots**: name, emoji, job description, provider (claude/codex/gemini/opencode),
   model, permission level, workspace dir. Each bot gets a home dir with `MEMORY.md`.
3. **Chat**: DM thread per bot, live-streamed output (text, tool calls), session
   resume per thread via the CLI's own session id, cancel button.
4. **Channels**: group threads with several bots. `@name` mentions trigger bots;
   bots can `@mention` each other (hop limit) — bots talking to bots.
5. **Memory**: per-bot `MEMORY.md` injected into every run; bots are told they
   may append durable facts to it.
6. **Skills**: shared library of `SKILL.md` folders (Claude-skill compatible format),
   enabled per bot; `/skill-name args` in the composer expands to the skill.
7. **Routines**: cron schedule + prompt (or skill) for a bot, posts result into a
   thread; pause/resume; run-now; next-run shown. Runs while the server runs.
8. **CLI**: `crewbase` (start), `crewbase doctor`, `crewbase bots`, `crewbase ask <bot> <msg>`,
   `crewbase routines`.
9. **Safety**: binds 127.0.0.1 only, per-install secret token required on every API
   call, Origin/Host check (blocks drive-by localhost attacks), permission levels map to
   each CLI's own sandbox flags, default = workspace-write, never yolo by default.

## Non-goals (v0.1)

Cloud hosting, mobile app, agent-to-agent meetings across people (v0.2 headline),
computer-use VM, Slack/Telegram bridges (v0.2), multi-user auth.

## Architecture

```
crewbase (single npm package, Node >= 22.5, zero native deps)
├─ src/core        types, config paths, db (node:sqlite), event bus
├─ src/providers   adapter per CLI: detect(), command(), parse(line) -> CrewEvent[]
├─ src/engine      runner (spawn, stream, cancel, timeout), prompt builder,
│                  mention router (channels), skills, memory, scheduler (croner)
├─ src/server      Hono HTTP API + SSE event stream + static web
├─ src/cli         commander-free tiny arg parser, commands
└─ web/            React + Vite + Tailwind dashboard (built into dist/web)
```

Data lives in `~/.crewbase` (override `CREWBASE_HOME`):
`crewbase.db`, `token`, `bots/<handle>/MEMORY.md`, `bots/<handle>/workspace/`,
`skills/<name>/SKILL.md`.

### Normalized events (`CrewEvent`)

`session {sessionId}` · `text {text}` (delta or full chunk) · `tool {id,name,input}` ·
`tool_result {id,output,isError}` · `usage {inputTokens,outputTokens,costUsd?}` ·
`error {message}` · `done {text}`.

### Provider command mapping

| | claude | codex | gemini | opencode |
|---|---|---|---|---|
| run | `claude -p <p> --output-format stream-json --verbose` | `codex exec --json --skip-git-repo-check <p>` | `gemini -p <p> -o stream-json` | `opencode run --format json <p>` |
| resume | `--resume <id>` | `codex exec resume <id> --json <p>` | `--resume <id>` | `-s <id>` |
| model | `--model` | `-m` | `-m` | `-m` |
| system | `--append-system-prompt` | prepended to prompt | prepended | prepended |
| read-only | `--permission-mode plan` | `-s read-only` | `--approval-mode plan` | (prompt) |
| workspace | `--permission-mode acceptEdits` | `-s workspace-write` | `--approval-mode auto_edit` | default |
| full | `--dangerously-skip-permissions` | `--dangerously-bypass-approvals-and-sandbox` | `--yolo` | default |

### API (all under `/api`, header `x-crewbase-token`)

- `GET /health` (no token) · `GET /providers` (detected CLIs)
- `GET/POST /bots`, `GET/PATCH/DELETE /bots/:id`, `GET/PUT /bots/:id/memory`
- `GET/POST /threads` (`{kind:'dm'|'channel', name, botIds}`), `GET /threads/:id/messages`
- `POST /threads/:id/messages` `{text}` → routes to bot(s), returns created runs
- `GET /runs/:id`, `POST /runs/:id/cancel`
- `GET/POST /routines`, `PATCH/DELETE /routines/:id`, `POST /routines/:id/run`
- `GET/POST /skills`, `GET/PUT/DELETE /skills/:name`
- `GET /events?token=` SSE: `message.created`, `message.updated`, `run.updated`, `run.event`, `routine.updated`

## Launch hook

"Grok Bot costs $120/mo and only runs Grok. crewbase is free, local, and runs your
whole crew on Claude Code, Codex and Gemini — the subscriptions you already pay for."
