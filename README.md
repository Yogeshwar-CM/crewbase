<div align="center">

# 🧑‍🤝‍🧑 crewbase

**Your AI crew, on the subscriptions you already pay for.**

Persistent AI teammates with their own memory, skills and schedules, running on the
**Claude Code, Codex, Gemini CLI and opencode** you already have installed.
Free, open source, and 100% local.

[![CI](https://github.com/Yogeshwar-CM/crewbase/actions/workflows/ci.yml/badge.svg)](https://github.com/Yogeshwar-CM/crewbase/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/crewbase?color=cb3837)](https://www.npmjs.com/package/crewbase)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

```bash
npx crewbase
```

<img src="docs/screenshot.png" alt="crewbase dashboard: a #launch channel where three bots hand work to each other" width="900" />

</div>

---

Hosted "AI teammate" products like Grok Bot charge a monthly fee, lock you into one
vendor's models and keep your bots, skills and memory on their servers.

**crewbase** gives you the same idea (named bots with a job that remember you, run
routines on a schedule and talk to each other in channels) on your own machine,
powered by the agent CLIs you already pay for.

|  | Hosted AI teammates | **crewbase** |
|---|---|---|
| Price | Monthly subscription per seat | **Free** (uses your existing Claude / ChatGPT / Gemini plans) |
| Models | One vendor | **Claude Code, Codex, Gemini CLI, opencode** — mix them in one crew |
| Where it runs | Their cloud | **Your laptop** (127.0.0.1 only) |
| Memory & skills | Locked in their app | **Plain Markdown files** you can read, edit and version |
| Tools | What they integrate | **Everything your CLI can do**: your shell, repos, MCP servers, skills |
| Source | Closed | **MIT** |

## What you get

- **🤖 Bots with a job.** Give each bot a name, emoji, job description, provider, model and permission level. Every bot gets its own workspace folder.
- **🧠 Memory that sticks.** Each bot has a `MEMORY.md` that's loaded into every conversation and that it keeps up to date itself. Tell it once, and it remembers.
- **💬 DMs and channels.** Chat with one bot, or put several in a `#channel` and `@mention` them. Bots `@mention` each other to hand work off (with a hop limit, so they can't loop forever).
- **⏰ Routines.** Cron-scheduled prompts like "every weekday at 9, run `/daily-brief` and post it in #standup". Pause, resume or run now.
- **🧩 Skills.** Reusable `SKILL.md` playbooks (same format as Claude skills). Type `/review` or `/research` in the composer. Ships with `daily-brief`, `review` and `research`.
- **⚡ Live runs.** Watch replies stream in, with every tool call shown as it happens. Stop a run any time.
- **🖥️ CLI too.** `crewbase ask scout "what broke last night?"` for scripts and terminals.

## Quick start

You need **Node 22.13+** and at least one agent CLI that is installed and logged in:

| CLI | Install | Log in |
|---|---|---|
| Claude Code | `npm i -g @anthropic-ai/claude-code` | `claude` |
| Codex | `npm i -g @openai/codex` | `codex login` |
| Gemini CLI | `npm i -g @google/gemini-cli` | `gemini` (API key, Vertex or Code Assist) |
| opencode | `npm i -g opencode-ai` | `opencode auth login` |

```bash
npx crewbase doctor   # see which CLIs crewbase can drive
npx crewbase          # start the dashboard at http://127.0.0.1:4747
```

No agent CLI yet? Try the built-in demo crew, which runs on a mock agent and needs nothing else installed:

```bash
npx crewbase demo
```

### From the terminal

```bash
crewbase bot add scout --provider claude --job "Watches my repos and summarizes what changed" --emoji 🛰️
crewbase ask scout "what changed in ~/code/api this week?"
crewbase routine add scout --name "Morning brief" --schedule weekdays --prompt "/daily-brief"
crewbase                       # routines fire while crewbase is running
```

## How it works

```
 you ── web dashboard / CLI
          │
          ▼
   crewbase server (127.0.0.1, token-protected)
   ├─ router     DMs, @mentions, bot→bot hand-offs
   ├─ scheduler  cron routines
   ├─ memory     ~/.crewbase/bots/<bot>/MEMORY.md
   ├─ skills     ~/.crewbase/skills/<skill>/SKILL.md
   └─ runner ──► claude -p --output-format stream-json …
                 codex exec --json …
                 gemini -p -o stream-json …
                 opencode run --format json …
```

crewbase spawns your CLI in headless mode inside the bot's workspace and gives it the
bot's job, memory, crew roster and skills as a system prompt. It parses the CLI's JSON
event stream into one common format and resumes the CLI's own session on every
message, so each conversation keeps its full context. Everything is stored in a single
SQLite file under `~/.crewbase`.

## Safety

- The server binds to **127.0.0.1** only. Every API call needs a random per-install token, and requests with a foreign `Origin` or `Host` header are rejected, which blocks drive-by attacks from websites against localhost.
- **Permission levels** map to each CLI's own sandbox:

  | Level | Claude Code | Codex | Gemini CLI |
  |---|---|---|---|
  | `read-only` | `--permission-mode plan` | `-s read-only` | `--approval-mode plan` |
  | `workspace` (default) | `--permission-mode acceptEdits` | `-s workspace-write` | `--approval-mode auto_edit` |
  | `full` | `--dangerously-skip-permissions` | `--dangerously-bypass-approvals-and-sandbox` | `--yolo` |

  `full` lets a bot run any command without asking. Only use it in a workspace you're happy to lose.
- Bots run with your user's credentials, just like when you run the CLI yourself. Treat a bot's workspace like a terminal you've left open.

## Roadmap

- [ ] **Agent meetings**: your bots meet someone else's bots through a signed invite, each side guided by a brief (goal, what can be shared, authority limits), with a live spectator view and two-key sign-off
- [ ] Slack, Telegram and email bridges
- [ ] Webhook and file-change triggers for routines
- [ ] Desktop app wrapper and tray notifications
- [ ] More providers (Cursor CLI, Amp, Kimi, Antigravity)

## Development

```bash
git clone https://github.com/Yogeshwar-CM/crewbase && cd crewbase
npm install
npm test                 # vitest: adapters, engine, scheduler, API
npm run build            # server → dist/, web → dist/web
npm start                # run the built app
```

For hot reload, run the API with `CREWBASE_DEV_ORIGIN=http://localhost:5173 npm run dev` and the UI with `npm run dev:web`.

See [CONTRIBUTING.md](CONTRIBUTING.md). Adding a provider means writing one small adapter in `src/providers/`.

## License

[MIT](LICENSE). crewbase is not affiliated with Anthropic, OpenAI, Google, xAI or the opencode project. It drives their CLIs as you'd run them yourself.
