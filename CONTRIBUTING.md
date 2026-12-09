# Contributing to crewbase

Thanks for helping. Issues and PRs are welcome.

## Setup

```bash
npm install
npm test
npm run typecheck
```

Node 22.13+ is required (crewbase uses the built-in `node:sqlite`).

## Layout

- `src/core`: types, SQLite store, event bus, paths
- `src/providers`: one adapter per agent CLI
- `src/engine`: runner, prompt builder, router, memory, skills, scheduler
- `src/server`: HTTP API + SSE + static web
- `src/cli`: the `crewbase` command
- `web/`: React dashboard

## Adding a provider

1. Create `src/providers/<id>.ts` exporting a `Provider`:
   - `command(spec)` builds the headless CLI call (prompt, resume id, model, permission flags).
   - `createParser()` maps each JSON line the CLI prints into `CrewEvent`s: `session`, `text`, `tool`, `tool_result`, `usage`, `error`, `done`.
2. Register it in `src/providers/index.ts` and add the id to `ProviderId` in `src/core/types.ts`.
3. Add a parser test with a real captured output sample in `test/fixtures/`. Strip anything personal from it first.

## Pull requests

- Keep PRs focused, and add or update tests for behavior changes.
- `npm run typecheck && npm test` must pass.
