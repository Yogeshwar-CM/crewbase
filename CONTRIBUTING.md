# Contributing to crewbase

Thanks for helping. crewbase is small on purpose: most features are one file plus a test,
so a first PR here is a realistic afternoon. Issues and PRs are welcome.

## Find something to work on

- Issues labelled [`good first issue`](https://github.com/Yogeshwar-CM/crewbase/labels/good%20first%20issue) are scoped to one file or one command, with the files to touch named in the issue.
- [`help wanted`](https://github.com/Yogeshwar-CM/crewbase/labels/help%20wanted) issues are bigger but still self-contained.
- Comment on an issue to say you're taking it, so two people don't build the same thing. If you go quiet for a week, someone else may pick it up.
- Got an idea that isn't an issue yet? Open one first with a sentence on what it's for, so we can agree on the shape before you write code.

## Setup

```bash
git clone https://github.com/Yogeshwar-CM/crewbase && cd crewbase
npm install
npm test
npm run typecheck
```

Node 22.13+ is required (crewbase uses the built-in `node:sqlite`).

You don't need any agent CLI installed to work on crewbase. The `mock` provider
(`src/engine/warm-mock.ts`) answers prompts like `MOCK_REPLY: hello`, `MOCK_APPROVAL`
and `MOCK_SLOW`, and every engine test runs against it. `npx tsx src/cli/index.ts demo`
starts a demo crew on it in a separate `~/.crewbase-demo` folder.

## Layout

- `src/core`: types, SQLite store, event bus, paths
- `src/providers`: one adapter per agent CLI
- `src/engine`: runner, warm process pool, prompt builder, router, memory, skills, scheduler
- `src/bridges`: chat apps that talk to the crew (Telegram today)
- `src/server`: HTTP API + SSE + static web
- `src/cli`: the `crewbase` command
- `web/`: React dashboard
- `test/`: vitest, one file per area

## Adding a provider

1. Create `src/providers/<id>.ts` exporting a `Provider`:
   - `command(spec)` builds the headless CLI call (prompt, resume id, model, permission flags).
   - `createParser()` maps each JSON line the CLI prints into `CrewEvent`s: `session`, `text`, `tool`, `tool_result`, `usage`, `error`, `done`.
2. Register it in `src/providers/index.ts` and add the id to `ProviderId` in `src/core/types.ts`.
3. Add a parser test with a real captured output sample in `test/fixtures/`. Strip anything personal from it first.
4. Add a row to the provider tables in `README.md` (install, log in, permission flags).

## Adding a bridge

A bridge connects a chat app to the crew. `src/bridges/telegram.ts` is the reference:

1. Inbound: turn the app's message into `crew.postUserMessage(threadId, text)`. Keep a link from each chat to a crewbase thread.
2. Outbound: subscribe to `crew.bus` and forward `run.updated` (finished runs) and `approval.updated` (prompts and their outcome) for linked threads.
3. Safety first: answer only people the owner paired, never in shared or public rooms by default, and never log tokens.
4. Inject the network client (like `TelegramApi`) so tests run without the real service. See `test/telegram.test.ts`.
5. Start it from `startServer` in `src/server/app.ts` and add a `crewbase <bridge>` CLI command for setup.

## Pull requests

- Keep PRs focused, and add or update tests for behavior changes.
- `npm run typecheck && npm test` must pass. CI runs both on every PR.
- Describe what a user would see before and after your change. A screenshot or a short clip helps for UI work.
- Don't commit captured output, logs or screenshots that hold personal data, tokens or paths from your machine.

## Be kind

Assume good intent, explain the why in reviews, and help first-time contributors land their PR.
