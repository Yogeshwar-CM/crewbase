import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface Paths {
  home: string;
  db: string;
  token: string;
  bots: string;
  skills: string;
}

export function resolvePaths(home = process.env.CREWBASE_HOME ?? join(homedir(), ".crewbase")): Paths {
  const paths: Paths = {
    home,
    db: join(home, "crewbase.db"),
    token: join(home, "token"),
    bots: join(home, "bots"),
    skills: join(home, "skills"),
  };
  for (const dir of [paths.home, paths.bots, paths.skills]) mkdirSync(dir, { recursive: true });
  return paths;
}

export function botHome(paths: Paths, handle: string): string {
  return join(paths.bots, handle);
}
