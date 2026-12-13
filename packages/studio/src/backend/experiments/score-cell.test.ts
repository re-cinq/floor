import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { scoreCell } from "./score-cell.js";

const scratches: string[] = [];
const LATIN1 = Buffer.from("caf\xe9 au lait\n", "latin1");

afterEach(() => {
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function scratch(): string {
  const folder = mkdtempSync(join(tmpdir(), "score-cell-"));

  scratches.push(folder);

  return folder;
}

const git = (repo: string, ...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();

describe("scoreCell", () => {
  it("writes a patch that gives back a latin1 file byte for byte when the user's git colours diffs and leaves out prefixes", async () => {
    const checkout = scratch();

    git(checkout, "init", "-q");
    git(checkout, "commit", "-q", "--allow-empty", "-m", "start");
    const startSha = git(checkout, "rev-parse", "HEAD");
    const env = { ...process.env, GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "diff.noprefix", GIT_CONFIG_VALUE_0: "true", GIT_CONFIG_KEY_1: "color.ui", GIT_CONFIG_VALUE_1: "always" };

    const folder = scratch();

    writeFileSync(join(checkout, "menu.txt"), LATIN1);
    await scoreCell({ checkout, startSha, subjectRepo: checkout, folder, env });
    const applied = scratch();

    git(applied, "init", "-q");
    git(applied, "apply", join(folder, "diff.patch"));

    expect(readFileSync(join(applied, "menu.txt"))).toEqual(LATIN1);
  });
});
