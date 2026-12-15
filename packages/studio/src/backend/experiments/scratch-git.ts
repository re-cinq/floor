import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Helpers for tests that run git for real on scratch repositories. */
export const BRANCH = "experiments/alpha/v1/t-1/haiku/rep-1";

const AUTHOR = ["-c", "user.name=Author", "-c", "user.email=author@example.com"];
const scratches: string[] = [];

export function removeScratches(): void {
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
}

export function commit(repo: string, file: string, text: string): string {
  writeFileSync(join(repo, file), text);
  gitIn(repo, ["add", file]);
  gitIn(repo, [...AUTHOR, "commit", "-q", "-m", file]);

  return gitIn(repo, ["rev-parse", "HEAD"]);
}

export function scratch(prefix: string): string {
  const folder = mkdtempSync(join(tmpdir(), prefix));

  scratches.push(folder);

  return folder;
}

export function gitIn(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}
