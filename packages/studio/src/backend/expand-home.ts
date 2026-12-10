// A path a person typed may start with ~ or ~/, which is the home folder of the user Studio runs as; ~other/ stays as typed.
import { homedir } from "node:os";
import { join } from "node:path";

export function homeExpanded(path: string): string {
  return expandHome(path, homedir());
}

export function expandHome(path: string, home: string): string {
  if (path === "~") return home;

  return path.startsWith("~/") ? join(home, path.slice(2)) : path;
}
