// The size of each file in a floor run's bag, read once per hash: a blob never changes.
import type { FloorClient } from "@re-cinq/floor-client";
import { isBlobHash } from "../test-run/blob-hash.js";
import type { BagEntry } from "../test-run/test-run-state.js";

const sizesByHash = new Map<string, Promise<number | undefined>>();

export async function withBlobSizes(client: FloorClient, bag: BagEntry[]): Promise<BagEntry[]> {
  return Promise.all(bag.map(async (entry) => (entry.kind === "file" && isBlobHash(entry.ref) ? sizedEntry(entry, await sizeOf(client, entry.ref)) : entry)));
}

function sizedEntry(entry: BagEntry, size: number | undefined): BagEntry {
  return size === undefined ? entry : { ...entry, size };
}

function sizeOf(client: FloorClient, hash: string): Promise<number | undefined> {
  const { blobs } = client;
  const known = sizesByHash.get(hash) ?? blobs.get(hash).then((stored) => stored?.bytes.length);

  sizesByHash.set(hash, known);

  return known;
}
