// The git arguments of a started run: each entered checkout folder becomes the git start item of its repository, and the folders stay findable by that repository's https url.
import { realpath } from "node:fs/promises";
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { Item } from "@re-cinq/floor-contracts";
import { repoRefOfUrl, repoUrlOfCheckout } from "./checkout-repo-url.js";

export interface EnteredCheckout {
  name: string;
  folder: string;
  url: string;
}

export async function enteredCheckoutsOf(asked: Record<string, Item>): Promise<EnteredCheckout[]> {
  const gitArguments = Object.entries(asked).filter(([, entry]) => entry.kind === "git");
  const checkouts = await Promise.all(
    gitArguments.map(async ([name, { ref: enteredFolder }]) => {
      const folder = await realpath(enteredFolder).catch(() => enteredFolder);

      return { name, folder, url: await repoUrlOfCheckout(folder) };
    }),
  );

  enforceNoTwoFoldersForOneUrl(checkouts);

  return checkouts;
}

export function gitItemsOf(checkouts: readonly EnteredCheckout[]): Record<string, Item> {
  return Object.fromEntries(checkouts.map(({ name, url }) => [name, { kind: "git", ref: repoRefOfUrl(url), by: "start" }]));
}

export function firstRepoOf(checkouts: readonly EnteredCheckout[]): string | undefined {
  const first = checkouts.at(0);

  return first === undefined ? undefined : repoRefOfUrl(first.url);
}

export function foldersByUrl(checkouts: readonly EnteredCheckout[]): Record<string, string> {
  return Object.fromEntries(checkouts.map(({ url, folder }) => [url, folder]));
}

function enforceNoTwoFoldersForOneUrl(checkouts: readonly EnteredCheckout[]): void {
  const clashes = checkouts.flatMap((second, index) =>
    checkouts
      .slice(0, index)
      .filter((first) => first.url === second.url && first.folder !== second.folder)
      .map((first) => `the git arguments ${first.name} and ${second.name} name two checkouts of ${second.url}; pick one folder for both or checkouts of different repositories`),
  );

  enforce(clashes.length === 0, clashes.join("\n"));
}
