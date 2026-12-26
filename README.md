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
npx crewbase
```

[Download Desktop App (macOS · Linux · Windows)](https://github.com/Yogeshwar-CM/crewbase/releases)

<img src="docs/demo/crewbase-demo-clip.gif" alt="crewbase demo: Atlas plans a landing page and hands the build to Forge in a #launch channel" width="920" />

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

- **Warm CLI sessions & live run controls.** Keeps a long-lived process warm per active thread for **Claude Code** (`--input-format stream-json`) and **Codex** (`codex app-server`) with idle timeout, process cap, and automatic fallback to one-shot runs. While a bot is working you can **Stop**, **Queue** follow-ups, **Steer** mid-turn (on Codex), and answer inline **Allow once / Deny** approval prompts in `workspace` mode (unanswered prompts deny automatically).
- **Per-thread git worktrees (opt-in).** Start an isolated session copy on its own git branch from the pane menu without touching your main checkout; deleting a session never deletes a worktree that has uncommitted or unmerged work.
- **Customizable split-pane workbench.** Tile any combination of agent sessions, **Git Diff**, **File Explorer**, **GitHub Pull Requests**, and **Integrated Terminals** in one window — drag to resize, split right (`⌘\`) or down (`⌘⇧\`), switch presets (`Single`, `Dual`, `Workbench`, `PR Review`, `Quad`), or save your own custom layouts.
- **Multi-session side-by-side.** Run multiple bot DMs and `#channels` simultaneously in the same window (`⌘`-click or click the split button on any bot/channel in the sidebar).
- **Git Diff, Files, PRs & Terminal built in.** Inspect working/staged diffs with line numbers, browse workspace files, view GitHub PRs with CI checks and diffs (via `gh`), send any file/diff/PR straight to a bot with one click, and run commands in live integrated terminals.
- **Bots with a job.** Give each bot a name, a generated character, a job description, provider, model and permission level. Every bot gets its own workspace folder.
- **Backup model.** Give a bot a second CLI or model, like Codex behind Claude Code. When the main one reports a usage or rate limit or is overloaded, the turn is answered on the backup and the thread says so. A turn that already ran tools is never replayed, so nothing happens twice.
- **Memory that sticks.** Each bot has a `MEMORY.md` loaded into every conversation that it keeps up to date itself. Tell it once, and it remembers.
- **DMs and channels.** Chat with one bot, or put several in a `#channel` and `@mention` them. Bots `@mention` each other to hand work off (with a hop limit, so they can't loop forever).
- **Routines & Skills.** Cron-scheduled prompts (`/daily-brief`, `/review`, `/research`) and reusable `SKILL.md` playbooks.
- **Your crew in your pocket (Telegram).** Message any bot or `#channel` from your phone, get routine results there, and answer **Allow once / Deny** prompts with a tap. It long-polls Telegram from your machine, so there's no public URL, tunnel or cloud, and only the Telegram accounts you pair can talk to it.
- **Guided first run.** Pick an agent CLI, a folder and a job, and get the first answer in a minute. Each CLI shows **Ready**, **Needs sign-in** or **Not installed**, with a fix and a **Retry**.
- **Search everything (`⌘K`).** Find messages, files and routines and jump straight to the exact message.
- **Usage and Library.** See tokens and runs per bot and per day, and browse every file your crew has made.
- **Never miss an approval or a result.** Tray icon, desktop notifications and a badge; on Windows and Linux, closing the window keeps the crew running in the tray.
- **Desktop app + CLI.** Native macOS, Linux and Windows installers that remember their port and window, plus `crewbase ask scout "what broke last night?"` for scripts and terminals.

> The Telegram bridge, backup model, update notes, guided first run, `⌘K` search, Usage and Library pages and tray notifications are on `main` and ship in the next release. The current installers and `npx crewbase` are v0.4.0. See [CHANGELOG.md](CHANGELOG.md).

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
npx crewbase doctor   # see which CLIs crewbase can drive
npx crewbase          # start the dashboard at http://127.0.0.1:4747
```

No agent CLI yet? The built-in demo crew runs on a mock agent:

```bash
npx crewbase demo
```

### Updating

Crewbase tells you when a new version is out: a small "Update to vX" pill in the status bar, and a "What's new" note once after you update. The desktop app links to the download; the CLI prints `npm i -g crewbase@latest` on start when npm has a newer version. Your bots, chats and memory stay as they are.

The check only asks GitHub (or npm) for the latest version number. Turn it off in Settings, or for every app on a machine with `CREWBASE_NO_UPDATE_CHECK=1`.

### From the terminal

```bash
crewbase bot add scout --provider claude --job "Watches my repos and summarizes what changed" --backup codex
crewbase ask scout "what changed in ~/code/api this week?"
crewbase routine add scout --name "Morning brief" --schedule weekdays --prompt "/daily-brief"
crewbase                       # routines fire while crewbase is running
```

### From your phone (Telegram)

1. In Telegram, message [@BotFather](https://t.me/BotFather), send `/newbot` and copy the token it gives you.
2. Connect it and pair your account with a one-time code:

   ```bash
   crewbase telegram setup        # paste the token; then send the /pair code it shows to your bot
   crewbase                       # the bridge runs while crewbase is running
   ```

3. Message your bot. Plain text goes to your first bot; `@forge fix the build` switches to Forge, `/use #launch` links the chat to a channel, `/bots` lists everyone and `/stop` stops a run. Replies, hand-offs and routine results in the linked thread come back to the chat, and approval prompts arrive with **Allow once** and **Deny** buttons.

`crewbase telegram status` shows who is paired; `crewbase telegram off` removes the token.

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
   └─ runner ──► warm pool: claude -p --input-format stream-json …
                            codex app-server (JSON-RPC stdio)
                 one-shot:  gemini -p -o stream-json …
                            opencode run --format json …
```

crewbase keeps a warm CLI process per active thread for Claude Code and Codex (with an idle
timeout, a concurrency cap, clean process-group teardown, and automatic fallback to one-shot
runs), and spawns Gemini CLI and opencode in headless JSON-stream mode. Each bot receives its
job, memory, crew roster and skills as a system prompt, and its CLI session ID is persisted in
SQLite under `~/.crewbase` so restarts resume cleanly. See [docs/T3-PARITY.md](docs/T3-PARITY.md)
for the feature parity roadmap.

## Safety

- The server binds to **127.0.0.1** only. Every API call needs a random per-install token, and requests with a foreign `Origin` or `Host` header are rejected, which blocks drive-by attacks from websites against localhost.
- **Permission levels** map to each CLI's own sandbox:

  | Level | Claude Code | Codex | Gemini CLI |
  |---|---|---|---|
  | `read-only` | `--permission-mode plan` | `-s read-only` | `--approval-mode plan` |
  | `workspace` (default) | `--permission-mode acceptEdits` | `-s workspace-write` | `--approval-mode auto_edit` |
  | `full` | `--dangerously-skip-permissions` | `--dangerously-bypass-approvals-and-sandbox` | `--yolo` |

  opencode has no permission flags; it follows its own settings.

  `full` lets a bot run any command without asking. Only use it in a workspace you're happy to lose.
- Bots run with your user's credentials, just like when you run the CLI yourself. Treat a bot's workspace like a terminal you've left open.
- **Telegram** only answers Telegram user ids you paired (`crewbase telegram pair`) and only in private chats; group chats and strangers are ignored, and messages sent while crewbase was off are skipped rather than run late. The bot token lives in `~/.crewbase/telegram.json`, readable only by you. Anyone holding your phone can drive your crew, so keep bots that have `full` permission off Telegram-linked threads.

## Roadmap

- [x] Native desktop app for macOS, Linux and Windows
- [ ] **Agent meetings**: your bots meet someone else's bots through a signed invite, each side guided by a brief (goal, what can be shared, authority limits), with a live spectator view and two-key sign-off
- [x] Telegram bridge: chat, routine results and approvals from your phone
- [ ] Slack, Discord and email bridges (follow the Telegram bridge in `src/bridges/`)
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
