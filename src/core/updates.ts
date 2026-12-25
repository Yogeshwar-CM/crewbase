/**
 * Update checks. Crewbase asks GitHub Releases (desktop app and dashboard) or
 * the npm registry (CLI) whether a newer version exists. Nothing is downloaded
 * or installed here: the user decides when to update.
 *
 * Checks are cached, time out quickly, never throw, and are skipped when
 * CREWBASE_NO_UPDATE_CHECK is set or in CI.
 */

export const RELEASES_REPO = "Yogeshwar-CM/crewbase";
const NPM_PACKAGE = "crewbase";
const DEFAULT_TIMEOUT_MS = 4000;
const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000;

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface UpdateInfo {
  current: string;
  latest: string | null;
  newer: boolean;
  /** Release page to download from. */
  url: string | null;
  /** Release notes (Markdown) for `latest`. */
  notes: string | null;
  publishedAt: string | null;
  checkedAt: string;
  /** Set when checks are turned off. */
  disabled?: boolean;
  /** Set when the check failed; the rest is then empty. */
  error?: string;
}

export interface ReleaseNotes {
  version: string;
  url: string;
  notes: string;
  publishedAt: string | null;
}

interface CheckOptions {
  fetch?: FetchLike;
  timeoutMs?: number;
  repo?: string;
}

const VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

export function isVersion(v: string): boolean {
  return VERSION_RE.test(v.trim());
}

/** Semver-ish compare: <0 if a<b, 0 if equal, >0 if a>b. A prerelease sorts before its release. */
export function compareVersions(a: string, b: string): number {
  const ma = VERSION_RE.exec(a.trim());
  const mb = VERSION_RE.exec(b.trim());
  if (!ma || !mb) return 0;
  for (let i = 1; i <= 3; i++) {
    const d = Number(ma[i]) - Number(mb[i]);
    if (d !== 0) return d;
  }
  const pa = ma[4];
  const pb = mb[4];
  if (pa === pb) return 0;
  if (!pa) return 1;
  if (!pb) return -1;
  return pa < pb ? -1 : 1;
}

export function updateChecksDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = (env.CREWBASE_NO_UPDATE_CHECK ?? "").trim().toLowerCase();
  if (flag && flag !== "0" && flag !== "false") return true;
  return Boolean(env.CI);
}

async function getJson(url: string, opts: CheckOptions, userAgent: string): Promise<unknown> {
  const doFetch = opts.fetch ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const res = await doFetch(url, {
      headers: { accept: "application/json", "user-agent": userAgent },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function toNotes(raw: unknown): ReleaseNotes | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.draft === true || r.prerelease === true) return null;
  const tag = typeof r.tag_name === "string" ? r.tag_name : "";
  if (!isVersion(tag)) return null;
  const url = typeof r.html_url === "string" && r.html_url.startsWith("https://github.com/") ? r.html_url : null;
  if (!url) return null;
  return {
    version: tag.replace(/^v/, ""),
    url,
    notes: typeof r.body === "string" ? r.body.slice(0, 20_000) : "",
    publishedAt: typeof r.published_at === "string" ? r.published_at : null,
  };
}

/** Latest published (non-draft, non-prerelease) GitHub release vs `current`. Never throws. */
export async function checkLatestRelease(current: string, opts: CheckOptions = {}): Promise<UpdateInfo> {
  const checkedAt = new Date().toISOString();
  const empty = { current, latest: null, newer: false, url: null, notes: null, publishedAt: null, checkedAt };
  try {
    const repo = opts.repo ?? RELEASES_REPO;
    const rel = toNotes(await getJson(`https://api.github.com/repos/${repo}/releases/latest`, opts, `crewbase/${current}`));
    if (!rel) return { ...empty, error: "No published release found" };
    return {
      current,
      latest: rel.version,
      newer: compareVersions(rel.version, current) > 0,
      url: rel.url,
      notes: rel.notes,
      publishedAt: rel.publishedAt,
      checkedAt,
    };
  } catch (e) {
    return { ...empty, error: (e as Error).name === "AbortError" ? "Timed out" : (e as Error).message };
  }
}

/** Notes for one release, for "What's new" after an update. Never throws. */
export async function releaseNotesFor(version: string, current: string, opts: CheckOptions = {}): Promise<ReleaseNotes | null> {
  version = version.trim();
  if (!isVersion(version)) return null;
  try {
    const repo = opts.repo ?? RELEASES_REPO;
    const tag = version.startsWith("v") ? version : `v${version}`;
    return toNotes(await getJson(`https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`, opts, `crewbase/${current}`));
  } catch {
    return null;
  }
}

/** Latest version on npm, or null. Never throws. */
export async function latestNpmVersion(current: string, opts: CheckOptions = {}): Promise<string | null> {
  try {
    const raw = (await getJson(`https://registry.npmjs.org/${NPM_PACKAGE}/latest`, opts, `crewbase/${current}`)) as {
      version?: unknown;
    };
    return typeof raw?.version === "string" && isVersion(raw.version) ? raw.version : null;
  } catch {
    return null;
  }
}

/** A forced check still waits this long after the last one (GitHub allows 60 anonymous calls an hour). */
const MIN_FORCE_GAP_MS = 60_000;

/** Caches the GitHub checks so the dashboard can ask freely. */
export class UpdateChecker {
  private cached: UpdateInfo | null = null;
  private inflight: Promise<UpdateInfo> | null = null;
  private cachedAt = 0;
  private notes = new Map<string, ReleaseNotes | null>();

  /** Notes for one version, cached; null when checks are off or none exist. */
  async notesFor(version: string): Promise<ReleaseNotes | null> {
    if (updateChecksDisabled(this.opts.env)) return null;
    const key = version.trim().replace(/^v/, "");
    if (this.notes.has(key)) return this.notes.get(key) ?? null;
    const found = await releaseNotesFor(key, this.current, this.opts);
    if (this.notes.size > 50) this.notes.clear();
    this.notes.set(key, found);
    return found;
  }

  constructor(
    private readonly current: string,
    private readonly opts: CheckOptions & { ttlMs?: number; env?: NodeJS.ProcessEnv } = {},
  ) {}

  async get(force = false): Promise<UpdateInfo> {
    if (updateChecksDisabled(this.opts.env)) {
      return {
        current: this.current,
        latest: null,
        newer: false,
        url: null,
        notes: null,
        publishedAt: null,
        checkedAt: new Date().toISOString(),
        disabled: true,
      };
    }
    const ttl = this.opts.ttlMs ?? DEFAULT_TTL_MS;
    // A failed check is retried sooner, but not on every call.
    const fresh = this.cached && Date.now() - this.cachedAt < (this.cached.error ? Math.min(ttl, 10 * 60_000) : ttl);
    const recent = this.cached && Date.now() - this.cachedAt < MIN_FORCE_GAP_MS;
    if ((!force || recent) && fresh && this.cached) return this.cached;
    if (this.inflight) return this.inflight;
    this.inflight = checkLatestRelease(this.current, this.opts).then((info) => {
      this.cached = info;
      this.cachedAt = Date.now();
      this.inflight = null;
      return info;
    });
    return this.inflight;
  }
}
