import { expect, it } from "vitest";
import { runScenarios } from "./assembly-run-store.fixtures.js";
import { MAX_ARCHIVE_BYTES, MAX_BLOB_BYTES } from "./blobs.js";
import { describeOnEachStore, FIXED_NOW } from "./store-harness.fixtures.js";

describeOnEachStore("BlobsStore.put", ({ blobs }) => {
  it("returns the sha256 of the bytes, prefixed", async () => {
    const { hash } = await blobs().put(Buffer.from("hello"));

    expect(hash).toBe("sha256-2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
  });

  it("returns the byte count as size", async () => {
    const { size } = await blobs().put(Buffer.from("hello"));

    expect(size).toBe(5);
  });

  it("is idempotent: putting the same bytes twice returns the same hash", async () => {
    const first = await blobs().put(Buffer.from("hello"));
    const second = await blobs().put(Buffer.from("hello"));

    expect(second.hash).toBe(first.hash);
  });

  it("refuses a blob over the size cap", async () => {
    await expect(blobs().put(Buffer.alloc(MAX_BLOB_BYTES + 1))).rejects.toThrow(/exceeds the/);
  });
}, { needs: ["blobs"] });

describeOnEachStore("BlobsStore.get", ({ blobs }) => {
  it("returns the stored bytes and content type", async () => {
    const { hash } = await blobs().put(Buffer.from("hello"), "text/plain");

    const blob = await blobs().get(hash);

    expect({ bytes: blob!.bytes.toString(), contentType: blob!.contentType }).toEqual({ bytes: "hello", contentType: "text/plain" });
  });

  it("returns null for a hash that was never put", async () => {
    expect(await blobs().get("sha256-nonexistent")).toBeNull();
  });
}, { needs: ["blobs"] });

describeOnEachStore("BlobsStore createdAt", (harness) => {
  const { openEntryVisit } = runScenarios(harness);

  it.each([
    { method: "put", save: () => harness.blobs().put(Buffer.from("hello")) },
    { method: "putForVisit", save: async () => harness.blobs().putForVisit((await openEntryVisit()).visitId, Buffer.from("hello")) },
  ])("is the floor's clock time 2026-01-01 for hello stored with $method", async ({ save }) => {
    const { hash } = await save();

    expect(await harness.blobs().get(hash)).toMatchObject({ createdAt: FIXED_NOW });
  });
}, { needs: ["blobs", "runs", "definitions"] });

describeOnEachStore("BlobsStore.putArchive", ({ blobs }) => {
  it("refuses an archive one byte over the archive cap", async () => {
    const oversize = MAX_ARCHIVE_BYTES + 1;

    await expect(blobs().putArchive(Buffer.alloc(oversize))).rejects.toThrow(
      new Error(`archive of ${oversize} bytes exceeds the ${MAX_ARCHIVE_BYTES}-byte cap`),
    );
  });

  it("stores the archive bytes under application/gzip", async () => {
    const { hash } = await blobs().putArchive(Buffer.from("archive"));

    expect(await blobs().get(hash)).toMatchObject({ bytes: Buffer.from("archive"), contentType: "application/gzip" });
  });
}, { needs: ["blobs"] });
