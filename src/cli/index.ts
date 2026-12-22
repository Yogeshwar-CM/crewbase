#!/usr/bin/env node
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { resolvePaths } from "../core/paths.js";
import type { PermissionLevel, ProviderId } from "../core/types.js";
import { Crew } from "../engine/crew.js";
import { Scheduler } from "../engine/scheduler.js";
import { detectProviders } from "../providers/index.js";
import { loadToken, startServer, VERSION } from "../server/app.js";
import { compareVersions, latestNpmVersion, updateChecksDisabled } from "../core/updates.js";
import { parseArgs, str } from "./args.js";
import { seedDemo } from "./demo.js";
import { telegramCommand } from "./telegram.js";

const HELP = `crewbase ${VERSION} — your AI crew, on the subscriptions you already pay for

Usage
  crewbase [start] [--port 4747] [--no-open]   start the local server + web dashboard
  crewbase demo                                 try it with a demo crew (no CLIs needed)
  crewbase doctor                               check which agent CLIs are installed
  crewbase bots                                 list bots
  crewbase bot add <handle> --provider claude|codex|gemini|opencode --job "..."
                   [--name N] [--emoji E] [--model M] [--permission read-only|workspace|full]
                   [--workspace DIR] [--backup codex|claude:sonnet]
  crewbase ask <handle> <message...>            message a bot and print its reply
  crewbase routines                             list routines
  crewbase routine add <handle> --name N --schedule "0 9 * * 1-5" --prompt "..."
  crewbase url                                  print the dashboard URL (with token)
  crewbase telegram setup|pair|allow|status|off talk to your crew from Telegram

Data lives in ~/.crewbase (set CREWBASE_HOME to change it).`;

function openBrowser(url: string): void {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
  execFile(cmd, [url], () => undefined);
}

/** `--backup codex` or `--backup claude:sonnet` -> a backup engine. */
function parseBackup(value: string | undefined): { provider: ProviderId; model: string | null } | undefined {
  if (!value) return undefined;
  const [provider, ...model] = value.split(":");
  return { provider: provider.trim() as ProviderId, model: model.join(":").trim() || null };
}

function fail(message: string): never {
  console.error(`crewbase: ${message}`);
  process.exit(1);
}

/** Relative folders on the command line mean relative to where you ran it; "~" is left for the server. */
function cliPath(p: string | undefined): string | undefined {
  if (!p?.trim()) return p;
  return p.trim().startsWith("~") ? p.trim() : resolve(p.trim());
}

/** Prints one line if npm has a newer crewbase. Never blocks startup or fails it. */
async function announceUpdate(): Promise<void> {
  if (updateChecksDisabled() || !process.stdout.isTTY) return;
  const latest = await latestNpmVersion(VERSION, { timeoutMs: 3000 });
  if (latest && compareVersions(latest, VERSION) > 0) {
    console.log(`  Update     crewbase ${latest} is out (you have ${VERSION}). Run: npm i -g crewbase@latest\n`);
  }
}

async function start(flags: Record<string, string | boolean>, demo = false): Promise<void> {
  const home = demo ? (process.env.CREWBASE_HOME ?? join(homedir(), ".crewbase-demo")) : undefined;
  const paths = resolvePaths(home);
  const port = Number(str(flags, "port") ?? process.env.CREWBASE_PORT ?? (demo ? 4748 : 4747));
  const devOrigin = process.env.CREWBASE_DEV_ORIGIN;
  let server;
  try {
    server = await startServer(paths, { port, allowOrigins: devOrigin ? [devOrigin] : [] });
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    if (err.code === "EADDRINUSE") fail(`port ${port} is busy. Is crewbase already running? Try --port ${port + 1}.`);
    throw e;
  }
  if (demo) seedDemo(server.crew, server.scheduler);
  const link = `${server.url}/#token=${server.token}`;
  const providers = await detectProviders(false);
  console.log(`\n  🧑‍🤝‍🧑 crewbase ${VERSION}${demo ? " (demo)" : ""}\n`);
  console.log(`  Dashboard  ${link}`);
  console.log(`  Data       ${paths.home}`);
  console.log(
    `  Agents     ${providers.map((p) => `${p.installed ? "✓" : "✗"} ${p.label}`).join("   ")}\n`,
  );
  if (server.telegram) console.log(`  Telegram   on (message your bot to reach the crew)\n`);
  if (flags.open !== false) openBrowser(link);
  void announceUpdate();
  const shutdown = async () => {
    console.log("\n  Stopping crewbase…");
    await server.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

async function doctor(): Promise<void> {
  const providers = await detectProviders(false);
  console.log("Agent CLIs crewbase can drive:\n");
  for (const p of providers) {
    console.log(`  ${p.installed ? "✓" : "✗"} ${p.label.padEnd(12)} ${p.installed ? p.version : `not found — ${p.hint}`}`);
  }
  const major = Number(process.versions.node.split(".")[0]);
  console.log(`\n  ${(major > 22 || (major === 22 && Number(process.versions.node.split(".")[1]) >= 13)) ? "✓" : "✗"} Node ${process.versions.node} ${(major > 22 || (major === 22 && Number(process.versions.node.split(".")[1]) >= 13)) ? "" : "(need >= 22.13)"}`);
  if (!providers.some((p) => p.installed)) console.log("\n  Install at least one agent CLI, or run `crewbase demo` to try the mock crew.");
}

function withCrew<T>(fn: (crew: Crew, scheduler: Scheduler) => T): T {
  const crew = new Crew(resolvePaths());
  const scheduler = new Scheduler(crew);
  try {
    return fn(crew, scheduler);
  } finally {
    // callers that need the crew after an await close it themselves
  }
}

async function main(): Promise<void> {
  const [command = "start", ...rest] = process.argv.slice(2);
  const { positionals, flags } = parseArgs(rest, ["open"]);

  switch (command) {
    case "start":
      return start(flags);
    case "demo":
      return start(flags, true);
    case "doctor":
      return doctor();
    case "url": {
      const paths = resolvePaths();
      const port = Number(str(flags, "port") ?? process.env.CREWBASE_PORT ?? 4747);
      console.log(`http://127.0.0.1:${port}/#token=${loadToken(paths)}`);
      return;
    }
    case "bots":
      return withCrew((crew) => {
        const bots = crew.store.listBots();
        if (!bots.length) console.log("No bots yet. Create one: crewbase bot add scout --provider claude --job \"...\"");
        for (const b of bots) console.log(`${b.emoji} @${b.handle.padEnd(14)} ${b.provider.padEnd(9)} ${b.permission.padEnd(10)} ${b.job}`);
        crew.close();
      });
    case "bot": {
      const [sub, handle] = positionals;
      if (sub !== "add" || !handle) fail("usage: crewbase bot add <handle> --provider claude --job \"...\"");
      return withCrew((crew) => {
        try {
          const bot = crew.createBot({
            handle,
            provider: (str(flags, "provider") ?? "") as ProviderId,
            job: str(flags, "job") ?? "",
            name: str(flags, "name"),
            emoji: str(flags, "emoji"),
            model: str(flags, "model"),
            permission: str(flags, "permission") as PermissionLevel | undefined,
            backup: parseBackup(str(flags, "backup")),
            workspace: cliPath(str(flags, "workspace")),
          });
          console.log(`Created ${bot.emoji} @${bot.handle} on ${bot.provider}. Workspace: ${bot.workspace}`);
        } catch (e) {
          fail((e as Error).message);
        } finally {
          crew.close();
        }
      });
    }
    case "ask": {
      const [handle, ...words] = positionals;
      if (!handle || !words.length) fail("usage: crewbase ask <handle> <message...>");
      const crew = new Crew(resolvePaths(), { approvalsEnabled: false });
      try {
        const bot = crew.requireBot(handle.replace(/^@/, ""));
        const dm = crew.store.findDm(bot.id);
        if (!dm) fail(`@${bot.handle} has no DM thread`);
        let printed = "";
        crew.bus.on((event) => {
          if (event.type === "message.updated" && event.message.botId === bot.id && event.message.threadId === dm.id) {
            const text = event.message.text;
            // Only print what extends the output so far; a final text that differs (e.g. Claude's last message only) is not re-sliced.
            if (text.startsWith(printed) && text.length > printed.length) {
              process.stdout.write(text.slice(printed.length));
              printed = text;
            }
          }
          if (event.type === "run.event" && event.event.type === "tool") {
            process.stderr.write(`\n  · ${event.event.name}\n`);
          }
        });
        const { runs } = crew.postUserMessage(dm.id, words.join(" "));
        const [run] = await crew.settle(runs);
        process.stdout.write("\n");
        if (run.status !== "succeeded") fail(run.error ?? `run ${run.status}`);
      } catch (e) {
        fail((e as Error).message);
      } finally {
        crew.close();
      }
      return;
    }
    case "routines":
      return withCrew((crew, scheduler) => {
        const list = scheduler.list();
        if (!list.length) console.log("No routines yet.");
        for (const r of list) {
          const bot = crew.store.getBot(r.botId);
          console.log(`${r.enabled ? "▶" : "⏸"} ${r.name.padEnd(20)} @${bot?.handle ?? "?"}  ${r.schedule}  ${r.prompt.slice(0, 60)}`);
        }
        crew.close();
      });
    case "routine": {
      const [sub, handle] = positionals;
      if (sub !== "add" || !handle) fail('usage: crewbase routine add <handle> --name N --schedule "0 9 * * *" --prompt "..."');
      return withCrew((crew, scheduler) => {
        try {
          const bot = crew.requireBot(handle.replace(/^@/, ""));
          const r = scheduler.create({
            botId: bot.id,
            name: str(flags, "name") ?? "",
            schedule: str(flags, "schedule") ?? "",
            prompt: str(flags, "prompt") ?? "",
          });
          console.log(`Created routine “${r.name}” for @${bot.handle} (${r.schedule}). It runs while \`crewbase\` is running.`);
        } catch (e) {
          fail((e as Error).message);
        } finally {
          scheduler.stop();
          crew.close();
        }
      });
    }
    case "telegram":
      return telegramCommand(resolvePaths(), positionals);
    case "help":
    case "--help":
    case "-h":
      console.log(HELP);
      return;
    case "--version":
    case "-v":
      console.log(VERSION);
      return;
    default:
      console.log(HELP);
      process.exit(1);
  }
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
