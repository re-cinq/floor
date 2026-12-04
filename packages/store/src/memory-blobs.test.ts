import { expect, it } from "vitest";
import type { BlobStorage } from "./blobs.js";
import { createMemoryBlobState, MemoryBlobStorage } from "./memory-blobs.js";

const now = new Date("2026-12-04T10:00:00Z");

function createStorage(): BlobStorage {
  return new MemoryBlobStorage({ state: createMemoryBlobState(), namedBlobs: () => new Set(), now: () => new Date(now) });
}

it.each<{ handedOver: string; change: (context: { storage: BlobStorage; hash: string; putBytes: Buffer }) => Promise<void> }>([
  { handedOver: "the Buffer given to put", change: async ({ putBytes }) => void putBytes.fill(0) },
  { handedOver: "the bytes returned by get", change: async ({ storage, hash }) => void (await storage.get(hash))!.bytes.fill(0) },
])("returns the original bytes from get after a caller changes $handedOver", async ({ change }) => {
  const storage = createStorage();
  const putBytes = Buffer.from("hello");
  const { hash } = await storage.put(putBytes);
  await change({ storage, hash, putBytes });

  expect((await storage.get(hash))!.bytes.toString()).toEqual("hello");
});

it("returns the original createdAt from get after a caller changes the createdAt returned by get", async () => {
  const storage = createStorage();
  const { hash } = await storage.put(Buffer.from("hello"));
  (await storage.get(hash))!.createdAt.setFullYear(1999);

  expect((await storage.get(hash))!.createdAt).toEqual(now);
});
