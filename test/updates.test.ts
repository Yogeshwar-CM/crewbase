import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  checkLatestRelease,
  compareVersions,
  isVersion,
  latestNpmVersion,
  releaseNotesFor,
  UpdateChecker,
  updateChecksDisabled,
} from "../src/core/updates.js";
import { VERSION } from "../src/core/version.js";

const release = (over: Record<string, unknown> = {}) => ({
  tag_name: "v0.5.0",
  html_url: "https://github.com/Yogeshwar-CM/crewbase/releases/tag/v0.5.0",
  body: "## New\n- Guided first run",
  published_at: "2026-12-30T10:00:00Z",
  draft: false,
  prerelease: false,
  ...over,
});

const fakeFetch = (payload: unknown, status = 200) => {
  const calls: string[] = [];
  const fn = async (url: string) => {
    calls.push(url);
    return new Response(JSON.stringify(payload), { status });
  };
  return { fn, calls };
};

describe("versions", () => {
  it("VERSION matches package.json", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    expect(VERSION).toBe(pkg.version);
  });

  it("compares semver, with prereleases before releases", () => {
    expect(compareVersions("0.5.0", "0.4.9")).toBeGreaterThan(0);
    expect(compareVersions("v0.4.0", "0.4.0")).toBe(0);
    expect(compareVersions("0.10.0", "0.9.0")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0-beta.1", "1.0.0")).toBeLessThan(0);
    expect(isVersion("1.2.3")).toBe(true);
    expect(isVersion("1.2")).toBe(false);
    expect(isVersion("../../x")).toBe(false);
  });

  it("can be turned off", () => {
    expect(updateChecksDisabled({ CREWBASE_NO_UPDATE_CHECK: "1" })).toBe(true);
    expect(updateChecksDisabled({ CI: "true" })).toBe(true);
    expect(updateChecksDisabled({ CREWBASE_NO_UPDATE_CHECK: "0" })).toBe(false);
    expect(updateChecksDisabled({})).toBe(false);
  });
});

describe("release checks", () => {
  it("reports a newer release with its notes", async () => {
    const f = fakeFetch(release());
    const info = await checkLatestRelease("0.4.0", { fetch: f.fn });
    expect(info.newer).toBe(true);
    expect(info.latest).toBe("0.5.0");
    expect(info.notes).toContain("Guided first run");
    expect(f.calls[0]).toBe("https://api.github.com/repos/Yogeshwar-CM/crewbase/releases/latest");
  });

  it("says not newer when up to date, and never throws on errors", async () => {
    expect((await checkLatestRelease("0.5.0", { fetch: fakeFetch(release()).fn })).newer).toBe(false);
    const failed = await checkLatestRelease("0.4.0", { fetch: fakeFetch({}, 500).fn });
    expect(failed.newer).toBe(false);
    expect(failed.error).toBe("HTTP 500");
    const broken = await checkLatestRelease("0.4.0", {
      fetch: async () => {
        throw new Error("offline");
      },
    });
    expect(broken.error).toBe("offline");
  });

  it("ignores drafts, prereleases and links off GitHub", async () => {
    expect((await checkLatestRelease("0.4.0", { fetch: fakeFetch(release({ prerelease: true })).fn })).newer).toBe(false);
    expect((await checkLatestRelease("0.4.0", { fetch: fakeFetch(release({ html_url: "https://evil.example/x" })).fn })).url).toBe(null);
  });

  it("fetches notes for one version by tag", async () => {
    const f = fakeFetch(release());
    const notes = await releaseNotesFor("0.5.0", "0.4.0", { fetch: f.fn });
    expect(notes?.version).toBe("0.5.0");
    expect(f.calls[0]).toBe("https://api.github.com/repos/Yogeshwar-CM/crewbase/releases/tags/v0.5.0");
    expect(await releaseNotesFor("nope", "0.4.0", { fetch: f.fn })).toBe(null);
  });

  it("reads the npm version", async () => {
    expect(await latestNpmVersion("0.4.0", { fetch: fakeFetch({ version: "0.5.1" }).fn })).toBe("0.5.1");
    expect(await latestNpmVersion("0.4.0", { fetch: fakeFetch({ version: "bad" }).fn })).toBe(null);
  });

  it("caches checks and honours the off switch", async () => {
    const f = fakeFetch(release());
    const checker = new UpdateChecker("0.4.0", { fetch: f.fn, env: {} });
    await checker.get();
    await checker.get();
    expect(f.calls).toHaveLength(1);
    // A forced check right after the last one still uses the cache.
    await checker.get(true);
    expect(f.calls).toHaveLength(1);
    const notes = await checker.notesFor("0.5.0");
    await checker.notesFor("v0.5.0");
    expect(notes?.version).toBe("0.5.0");
    expect(f.calls).toHaveLength(2);
    const off = new UpdateChecker("0.4.0", { fetch: f.fn, env: { CREWBASE_NO_UPDATE_CHECK: "1" } });
    expect((await off.get()).disabled).toBe(true);
    expect(await off.notesFor("0.5.0")).toBe(null);
    expect(f.calls).toHaveLength(2);
  });
});
