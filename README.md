<div align="center">

<img src="build/icon.svg" alt="crewbase" width="64" height="64" />

# crewbase

**Your AI crew, on the subscriptions you already pay for.**

Persistent AI teammates with their own memory, skills and schedules, running on the
**Claude Code, Codex, Gemini CLI and opencode** you already have installed.
Native desktop app for **macOS, Linux and Windows**, plus CLI. Free, open source, and 100% local.

[![CI](https://github.com/Yogeshwar-CM/crewbase/actions/workflows/ci.yml/badge.svg)](https://github.com/Yogeshwar-CM/crewbase/actions/workflows/ci.yml)
[![Release](https://github.com/Yogeshwar-CM/crewbase/actions/workflows/release.yml/badge.svg)](https://github.com/Yogeshwar-CM/crewbase/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

```bash
git clone https://github.com/Yogeshwar-CM/crewbase.git
cd crewbase && npm install && npm run dev
```

[Download Desktop App (macOS · Linux · Windows)](https://github.com/Yogeshwar-CM/crewbase/releases)

<img src="docs/screenshot.png" alt="crewbase app: a #release channel where Atlas, Forge and Lens hand a retry fix to each other" width="920" />

</div>

---

Hosted "AI teammate" products like Grok Bot charge a monthly fee, lock you into one
vendor's models and keep your bots, skills and memory on their servers.

**crewbase** gives you the same workflow — named bots with a job that remember you, run
routines on a schedule and hand work off in channels — as a native desktop app or local CLI,
powered by the agent CLIs you already pay for.

|  | Hosted AI teammates | **crewbase** |
|---|---|---|
| Price | Monthly subscription per seat | **Free** (uses your existing Claude / ChatGPT / Gemini plans) |
| Models | One vendor | **Claude Code, Codex, Gemini CLI, opencode** — mix them in one crew |
| Where it runs | Their cloud | **Your machine** (Desktop app or `127.0.0.1` server) |
| Memory & skills | Locked in their app | **Plain Markdown files** you can read, edit and version |
| Tools | What they integrate | **Everything your CLI can do**: your shell, repos, MCP servers, skills |
| Source | Closed | **MIT** |

## What you get

- **Customizable split-pane workbench.** Tile any combination of agent sessions, **Git Diff**, **File Explorer**, **GitHub Pull Requests**, and **Integrated Terminals** in one window — drag to resize, split right (`⌘\`) or down (`⌘⇧\`), switch presets (`Single`, `Dual`, `Workbench`, `PR Review`, `Quad`), or save your own custom layouts.
- **Multi-session side-by-side.** Run multiple bot DMs and `#channels` simultaneously in the same window (`⌘`-click or click the split button on any bot/channel in the sidebar).
- **Git Diff, Files, PRs & Terminal built in.** Inspect working/staged diffs with line numbers, browse workspace files, view GitHub PRs with CI checks and diffs (via `gh`), send any file/diff/PR straight to a bot with one click, and run commands in live integrated terminals.
- **Bots with a job.** Give each bot a name, a generated character, a job description, provider, model and permission level. Every bot gets its own workspace folder.
- **Memory that sticks.** Each bot has a `MEMORY.md` loaded into every conversation that it keeps up to date itself. Tell it once, and it remembers.
- **DMs and channels.** Chat with one bot, or put several in a `#channel` and `@mention` them. Bots `@mention` each other to hand work off (with a hop limit, so they can't loop forever).
- **Routines & Skills.** Cron-scheduled prompts (`/daily-brief`, `/review`, `/research`) and reusable `SKILL.md` playbooks.
- **Desktop app + CLI.** Native macOS, Linux and Windows installers, plus `crewbase ask scout "what broke last night?"` for scripts and terminals.

## Install

### Desktop App (macOS, Linux, Windows)

Download the latest installer from [GitHub Releases](https://github.com/Yogeshwar-CM/crewbase/releases):

- **macOS**: `.dmg` (Apple Silicon & Intel)
- **Linux**: `.AppImage` or `.deb` (x64 & arm64)
- **Windows**: `.exe` installer (x64)

Or run the desktop app from source:

```bash
git clone https://github.com/Yogeshwar-CM/crewbase && cd crewbase
npm install
npm run desktop
```

### CLI & Web Dashboard

You need **Node 22.13+** and at least one agent CLI that is installed and logged in:

| CLI | Install | Log in |
|---|---|---|
| Claude Code | `npm i -g @anthropic-ai/claude-code` | `claude` |
| Codex | `npm i -g @openai/codex` | `codex login` |
| Gemini CLI | `npm i -g @google/gemini-cli` | `gemini` (API key, Vertex or Code Assist) |
| opencode | `npm i -g opencode-ai` | `opencode auth login` |

```bash
git clone https://github.com/Yogeshwar-CM/crewbase.git && cd crewbase
npm install
npm run dev            # dashboard at http://127.0.0.1:4747
npx tsx src/cli/index.ts doctor
```

No agent CLI yet? The built-in demo crew runs on a mock agent:

```bash
npx tsx src/cli/index.ts demo
```

### From the terminal

```bash
crewbase bot add scout --provider claude --job "Watches my repos and summarizes what changed"
crewbase ask scout "what changed in ~/code/api this week?"
crewbase routine add scout --name "Morning brief" --schedule weekdays --prompt "/daily-brief"
crewbase                       # routines fire while crewbase is running
```

## How it works

```
 you ── desktop app (Electron) / web dashboard / CLI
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

- [x] Native desktop app for macOS, Linux and Windows
- [ ] **Agent meetings**: your bots meet someone else's bots through a signed invite, each side guided by a brief (goal, what can be shared, authority limits), with a live spectator view and two-key sign-off
- [ ] Slack, Telegram and email bridges
- [ ] Webhook and file-change triggers for routines
- [ ] More providers (Cursor CLI, Amp, Kimi, Antigravity)

## Development

```bash
git clone https://github.com/Yogeshwar-CM/crewbase && cd crewbase
npm install
npm test                 # vitest: adapters, engine, scheduler, API
npm run build            # server → dist/, web → dist/web
npm run desktop          # launch the desktop app
npm run dist:mac         # build macOS .dmg & .zip (also dist:linux, dist:win)
```

For hot reload, run the API with `CREWBASE_DEV_ORIGIN=http://localhost:5173 npm run dev` and the UI with `npm run dev:web`.

See [CONTRIBUTING.md](CONTRIBUTING.md). Adding a provider means writing one small adapter in `src/providers/`.

## License

[MIT](LICENSE). crewbase is not affiliated with Anthropic, OpenAI, Google, xAI or the opencode project. It drives their CLIs as you'd run them yourself.
