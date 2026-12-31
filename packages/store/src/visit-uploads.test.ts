import { blobHashOf } from "@re-cinq/floor-assembly-lines";
import { expect, it } from "vitest";
import { runScenarios, startReviewRunOn } from "./assembly-run-store.fixtures.js";
import { MAX_BLOB_BYTES } from "./blobs.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";

describeOnEachStore("BlobStorage.wasUploadedBy", (harness) => {
  const { store, openEntryVisit } = runScenarios(harness);

  async function twoVisits() {
    const { visitId } = await openEntryVisit();
    const runId = await startReviewRunOn(store, "github.com/re-cinq/lore", "https://github.com/re-cinq/lore/pull/413");
    const { visit } = await store().openVisit(runId, "review", 1);

    return { uploader: visitId, other: visit.id };
  }

  it("refuses a blob one byte over the size cap and records no upload of it", async () => {
    const { visitId } = await openEntryVisit();
    const oversize = Buffer.alloc(MAX_BLOB_BYTES + 1);

    const refusal = await harness
      .blobs()
      .putForVisit(visitId, oversize)
      .then(
        () => "stored",
        (error: Error) => error.message,
      );

    expect({ refusal, uploaded: await harness.blobs().wasUploadedBy(visitId, blobHashOf(oversize)) }).toEqual({
      refusal: `blob of ${MAX_BLOB_BYTES + 1} bytes exceeds the ${MAX_BLOB_BYTES}-byte cap`,
      uploaded: false,
    });
  });

  it("returns false for the hash of note.md another visit uploaded", async () => {
    const { uploader, other } = await twoVisits();
    const { hash } = await harness.blobs().putForVisit(uploader, Buffer.from("note.md"));

    expect(await harness.blobs().wasUploadedBy(other, hash)).toEqual(false);
  });

  it("returns false for the hash of note.md stored with plain put", async () => {
    const { visitId } = await openEntryVisit();
    const { hash } = await harness.blobs().put(Buffer.from("note.md"));

    expect(await harness.blobs().wasUploadedBy(visitId, hash)).toEqual(false);
  });

  it.each([
    { store: "an empty store", held: [] },
    { store: "a store already holding it", held: ["note.md"] },
  ])("returns true for the visit that uploaded note.md to $store", async ({ held }) => {
    const { visitId } = await openEntryVisit();
    await Promise.all(held.map((contents) => harness.blobs().put(Buffer.from(contents))));
    const { hash } = await harness.blobs().putForVisit(visitId, Buffer.from("note.md"));

    expect(await harness.blobs().wasUploadedBy(visitId, hash)).toEqual(true);
  });

  it("answers the same receipt when the visit uploads note.md again", async () => {
    const { visitId } = await openEntryVisit();
    const first = await harness.blobs().putForVisit(visitId, Buffer.from("note.md"));

    expect(await harness.blobs().putForVisit(visitId, Buffer.from("note.md"))).toEqual(first);
  });
}, { needs: ["blobs", "runs", "definitions"] });
