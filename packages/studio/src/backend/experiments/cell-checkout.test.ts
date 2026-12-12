import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cellCheckoutOf, instructionFileAboveOf, preparedCheckoutOf, type PreparedCheckoutInput } from "./cell-checkout.js";

const scratches: string[] = [];

function gitIn(repo: string, args: string[]): string {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
}

function createSubjectRepo(): { repo: string; startSha: string; laterSha: string } {
  const repo = mkdtempSync(join(tmpdir(), "studio-cell-repo-"));

  const commit = (file: string) => {
    writeFileSync(join(repo, file), file);
    gitIn(repo, ["add", file]);
    gitIn(repo, ["-c", "user.name=Author", "-c", "user.email=author@example.com", "commit", "-q", "-m", file]);

    return gitIn(repo, ["rev-parse", "HEAD"]);
  };

  scratches.push(repo);
  gitIn(repo, ["init", "-q"]);
  const startSha = commit("seed.txt");

  return { repo, startSha, laterSha: commit("later.txt") };
}

function checkoutInput(): PreparedCheckoutInput {
  const { repo, startSha } = createSubjectRepo();
  const root = mkdtempSync(join(tmpdir(), "studio-prepared-"));

  scratches.push(root);

  return { root, experiment: "alpha", task: "t-1", startSha, repo, env: process.env };
}

afterEach(() => {
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("preparedCheckoutOf", () => {
  it("fetches the start commit alone onto task/<task> with no remote, then runs setup in it", async () => {
    const { repo, startSha, laterSha } = createSubjectRepo();
    const root = mkdtempSync(join(tmpdir(), "studio-prepared-"));

    scratches.push(root);
    const prepared = await preparedCheckoutOf({ root, experiment: "alpha", task: "t-1", startSha, repo, setup: "echo ok > .setup-ok", env: process.env });
    const laterPresent = existsSync(join(prepared, ".git", "objects", laterSha.slice(0, 2), laterSha.slice(2)));

    expect({
      folder: prepared,
      head: gitIn(prepared, ["rev-parse", "HEAD"]),
      refs: gitIn(prepared, ["for-each-ref", "--format=%(refname)"]),
      remotes: gitIn(prepared, ["remote"]),
      laterPresent,
      setup: readFileSync(join(prepared, ".setup-ok"), "utf8").trim(),
    }).toEqual({ folder: join(root, "alpha", "prepared", `t-1-${startSha}`), head: startSha, refs: "refs/heads/task/t-1", remotes: "", laterPresent: false, setup: "ok" });
  });

  it("refuses a failing setup with the last 2000 characters of its output and leaves no prepared folder", async () => {
    const { repo, startSha } = createSubjectRepo();
    const root = mkdtempSync(join(tmpdir(), "studio-prepared-"));

    scratches.push(root);
    const failure = await preparedCheckoutOf({ root, experiment: "alpha", task: "t-1", startSha, repo, setup: "printf 'x%.0s' $(seq 1 2500); echo; echo boom >&2; exit 1", env: process.env }).catch((error: Error) => error.message);

    expect({ message: failure, length: (failure as string).length, left: existsSync(join(root, "alpha", "prepared", `t-1-${startSha}`)) }).toEqual({ message: expect.stringMatching(/^setup failed: x*\nboom\n$/), length: "setup failed: ".length + 2000, left: false });
  });

  it.each([
    { when: "one after the other", setup: "echo run >> .setup-count", ask: async (input: PreparedCheckoutInput) => [await preparedCheckoutOf(input), await preparedCheckoutOf(input)] },
    { when: "together", setup: "sleep 0.2; echo run >> .setup-count", ask: (input: PreparedCheckoutInput) => Promise.all([preparedCheckoutOf(input), preparedCheckoutOf(input)]) },
  ])("answers one folder and runs setup once for two cells that ask $when", async ({ setup, ask }) => {
    const [first = "", second] = await ask({ ...checkoutInput(), setup });

    expect({ same: second === first, setups: readFileSync(join(first, ".setup-count"), "utf8") }).toEqual({ same: true, setups: "run\n" });
  });

  it("rejects a start commit the repo does not have and leaves nothing in the prepared folder", async () => {
    const input = { ...checkoutInput(), startSha: "0".repeat(40) };
    const outcome = await preparedCheckoutOf(input).catch(() => "rejected");

    expect({ outcome, left: readdirSync(join(input.root, "alpha", "prepared")) }).toEqual({ outcome: "rejected", left: [] });
  });

  it("makes the checkout again when Studio was stopped while it made the first one", async () => {
    const input = checkoutInput();
    const draft = join(input.root, "alpha", "prepared", `t-1-${input.startSha}.draft`);

    mkdirSync(draft, { recursive: true });
    writeFileSync(join(draft, "half.txt"), "half");

    expect(readdirSync(await preparedCheckoutOf(input)).toSorted()).toEqual([".git", "seed.txt"]);
  });
});

describe("preparedCheckoutOf refusals", () => {
  it("refuses a repo that is no git repository, naming it, and prepares nothing", async () => {
    const repo = mkdtempSync(join(tmpdir(), "studio-not-repo-"));
    const root = mkdtempSync(join(tmpdir(), "studio-prepared-"));

    scratches.push(repo, root);
    const message = await preparedCheckoutOf({ root, experiment: "alpha", task: "t-1", startSha: "abc", repo, env: process.env }).catch((error: Error) => error.message);

    expect({ message, left: existsSync(join(root, "alpha")) }).toEqual({ message: `${repo} is not a git repository`, left: false });
  });
});

describe("cellCheckoutOf", () => {
  it("copies the prepared checkout to <version>/<task>/<arm>/rep-<n>/, leaving the prepared folder as it was", async () => {
    const { repo, startSha } = createSubjectRepo();
    const root = mkdtempSync(join(tmpdir(), "studio-prepared-"));

    scratches.push(root);
    const cell = await cellCheckoutOf({ root, experiment: "alpha", task: "t-1", startSha, repo, setup: "echo ok > .setup-ok", env: process.env, version: "v1", arm: "haiku", replicate: 2 });

    expect({
      folder: cell,
      head: gitIn(cell, ["rev-parse", "HEAD"]),
      branch: gitIn(cell, ["branch", "--show-current"]),
      setup: readFileSync(join(cell, ".setup-ok"), "utf8").trim(),
      prepared: existsSync(join(root, "alpha", "prepared", `t-1-${startSha}`, ".setup-ok")),
    }).toEqual({ folder: join(root, "alpha", "v1", "t-1", "haiku", "rep-2"), head: startSha, branch: "task/t-1", setup: "ok", prepared: true });
  });
});

describe("cellCheckoutOf for a cell folder", () => {
  it("leaves nothing of an interrupted run: not the file in the checkout, the run folder or the codex home", async () => {
    const input = checkoutInput();
    const folder = join(input.root, "alpha", "v1", "t-1", "haiku", "rep-1");

    for (const left of [folder, `${folder}.run`, `${folder}.codex`]) {
      mkdirSync(left, { recursive: true });
      writeFileSync(join(left, "stale.txt"), "stale");
    }

    await cellCheckoutOf({ ...input, version: "v1", arm: "haiku", replicate: 1 });

    expect({ stale: existsSync(join(folder, "stale.txt")), runFolder: existsSync(`${folder}.run`), codexHome: existsSync(`${folder}.codex`) }).toEqual({ stale: false, runFolder: false, codexHome: false });
  });

  it("keeps a relative link that setup made pointing inside the cell's own checkout", async () => {
    const cell = await cellCheckoutOf({ ...checkoutInput(), setup: "ln -s seed.txt linked.txt", version: "v1", arm: "haiku", replicate: 1 });

    expect(readlinkSync(join(cell, "linked.txt"))).toBe("seed.txt");
  });
});

describe("instructionFileAboveOf", () => {
  it("names a GEMINI.md in a folder above the cells folder", () => {
    const top = mkdtempSync(join(tmpdir(), "studio-above-"));
    const root = join(top, "cache", "floor-studio", "cells");

    scratches.push(top);
    mkdirSync(root, { recursive: true });
    writeFileSync(join(top, "GEMINI.md"), "x");
    expect(instructionFileAboveOf(root)).toBe(join(top, "GEMINI.md"));
  });
});
