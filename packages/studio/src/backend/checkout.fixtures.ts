import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export function git(folder: string, ...args: string[]): void {
  execFileSync("git", ["-C", folder, ...args]);
}

export function checkoutIn(parent: string, name: string, origin?: string): string {
  const folder = join(parent, name);
  mkdirSync(folder);
  git(folder, "init", "-q");
  if (origin !== undefined) git(folder, "remote", "add", "origin", origin);

  return folder;
}
