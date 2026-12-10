import { chmodSync, mkdirSync } from "node:fs";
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
  // Private to the current user: the DB holds conversations and the token file grants API access.
  for (const dir of [paths.home, paths.bots, paths.skills]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    try {
      chmodSync(dir, 0o700);
    } catch {
      // best effort on filesystems without POSIX modes
    }
  }
  return paths;
}

export function botHome(paths: Paths, handle: string): string {
  return join(paths.bots, handle);
}
