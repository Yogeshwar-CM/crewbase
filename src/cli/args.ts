export interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

/** Tiny argv parser: `--key value`, `--key=value`, `--flag`, `--no-flag`. */
export function parseArgs(argv: string[], booleans: string[] = []): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq > -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else if (arg.startsWith("--no-")) {
        flags[arg.slice(5)] = false;
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (booleans.includes(key) || next === undefined || next.startsWith("--")) flags[key] = true;
        else {
          flags[key] = next;
          i++;
        }
      }
    } else if (arg.startsWith("-") && arg.length === 2) {
      flags[arg.slice(1)] = true;
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

export function str(flags: ParsedArgs["flags"], key: string): string | undefined {
  const v = flags[key];
  return typeof v === "string" ? v : undefined;
}
