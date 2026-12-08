// The https url that names the repository a checkout folder came from, read from the host's git origin, or a local stand-in url when there is none.
import { execFile } from "node:child_process";
import { basename } from "node:path";
import { promisify } from "node:util";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { isFolder } from "./test-run-folder.js";

const execFileAsync = promisify(execFile);
const urlSchemes = new Set(["https:", "http:", "ssh:", "git:"]);
const httpsScheme = "https://";
const gitRefSeparator = "@";
const scpLikeOrigin = /^(?:(?<user>[^/]*)@)?(?<host>[^@/:]+):\/?(?<path>[^?#]+)/;

export async function repoUrlOfCheckout(folder: string): Promise<string> {
  enforce(await isFolder(folder), `${folder} is not a folder on disk`);

  return repoUrlOfOrigin(await originOf(folder)) ?? localCheckoutUrl(folder);
}

async function originOf(folder: string): Promise<string> {
  try {
    return (await execFileAsync("git", ["-C", folder, "remote", "get-url", "origin"])).stdout.trim();
  } catch {
    return "";
  }
}

function repoUrlOfOrigin(origin: string): string | undefined {
  const location = hostAndPathOf(origin);
  if (location === undefined || wouldBeCutAsGitRef(location.path)) return undefined;

  return `${httpsScheme}${location.host}${location.path}`.replace(/\/$/, "").replace(/\.git$/, "").toLowerCase();
}

export function repoRefOfUrl(url: string): string {
  return url.slice(httpsScheme.length);
}

function wouldBeCutAsGitRef(path: string): boolean {
  return path.includes(gitRefSeparator);
}

function hostAndPathOf(origin: string): { host: string; path: string } | undefined {
  return origin.includes("://") ? hostAndPathOfUrl(origin) : hostAndPathOfScpLike(origin);
}

function hostAndPathOfUrl(origin: string): { host: string; path: string } | undefined {
  if (!URL.canParse(origin)) return undefined;
  const { protocol, hostname, pathname } = new URL(origin);

  return urlSchemes.has(protocol) && hostname !== "" ? { host: hostname, path: pathname } : undefined;
}

function hostAndPathOfScpLike(origin: string): { host: string; path: string } | undefined {
  const groups = scpLikeOrigin.exec(origin)?.groups;

  return groups === undefined ? undefined : { host: groups.host, path: `/${groups.path}` };
}

function localCheckoutUrl(folder: string): string {
  return `${httpsScheme}local/checkout/${encodeURIComponent(basename(folder))}`.toLowerCase();
}
