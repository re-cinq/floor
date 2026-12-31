import { expect, it } from "vitest";
import { runScenarios, startReviewRunOn } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { LineBody } from "./types.js";

const LATER = new Date("2100-01-01T00:00:00Z");
const EARLIER = new Date("2000-01-01T00:00:00Z");

const LINE_WITH_TEMPLATE: LineBody = {
  entry: "done",
  exit: "done",
  args: {},
  files: {},
  nodes: [{ id: "done" }],
  edges: [],
};

describeOnEachStore("BlobStorage.reapUnreferenced", (harness) => {
  const { store, definitions, seedDigestLine, openEntryVisit } = runScenarios(harness);

  it("keeps a blob referenced by a start item's ref", async () => {
    const { hash } = await harness.blobs().put(Buffer.from("kept"));
    await seedDigestLine({ finding: { kind: "file" } });
    await store().start({ lineId: "digest", repo: "r", startItems: { finding: { kind: "file", ref: hash, by: "start" } } });

    const reaped = await harness.blobs().reapUnreferenced(LATER);

    expect(reaped).not.toContain(hash);
  });

  it("keeps a blob referenced by a produced report value", async () => {
    const { hash } = await harness.blobs().put(Buffer.from("kept"));
    const { visitId } = await openEntryVisit();
    await store().report(visitId, { outcome: "success", produced: { review_findings: hash } });

    const reaped = await harness.blobs().reapUnreferenced(LATER);

    expect(reaped).not.toContain(hash);
  });

  it("keeps a blob a visit's report names as its sessionRef", async () => {
    const { hash } = await harness.blobs().put(Buffer.from("session transcript"));
    const { visitId } = await openEntryVisit();
    await store().report(visitId, { outcome: "success", produced: {}, sessionRef: hash });

    expect(await harness.blobs().reapUnreferenced(LATER)).not.toContain(hash);
  });

  it("keeps a blob a session record's body names", async () => {
    const { hash } = await harness.blobs().put(Buffer.from("session snapshot"));
    const { visitId } = await openEntryVisit();
    await harness.records().append(visitId, [{ kind: "session", body: { ref: hash }, occurredAt: new Date("2026-01-01T00:00:00Z") }]);

    expect(await harness.blobs().reapUnreferenced(LATER)).not.toContain(hash);
  });

  it.each(["llm_call", "turn", "log"] as const)("keeps a blob a record of kind %s names as storedRef", async (kind) => {
    const { hash } = await harness.blobs().put(Buffer.from("whole record body"));
    const { visitId } = await openEntryVisit();
    await harness.records().append(visitId, [{ kind, body: { storedRef: hash }, occurredAt: new Date("2026-01-01T00:00:00Z") }]);

    expect(await harness.blobs().reapUnreferenced(LATER)).not.toContain(hash);
  });

  it("keeps a blob a repository's version of a line names as a file", async () => {
    const { hash } = await harness.blobs().put(Buffer.from("plan text"));
    await definitions().put("repo_line", "digest@github.com/acme/widgets", { ...LINE_WITH_TEMPLATE, files: { plan: hash } });

    expect(await harness.blobs().reapUnreferenced(LATER)).not.toContain(hash);
  });

  it("reaps a blob nothing references", async () => {
    const { hash } = await harness.blobs().put(Buffer.from("orphan"));

    const reaped = await harness.blobs().reapUnreferenced(LATER);

    expect(reaped).toContain(hash);
  });

  it("reaps an orphan blob when a visit has a log record with a null body", async () => {
    const { hash } = await harness.blobs().put(Buffer.from("orphan"));
    const { visitId } = await openEntryVisit();
    await harness.records().append(visitId, [{ kind: "log", body: null, occurredAt: new Date("2026-01-01T00:00:00Z") }]);

    expect(await harness.blobs().reapUnreferenced(LATER)).toContain(hash);
  });

  it("removes a reaped blob from the store", async () => {
    const { hash } = await harness.blobs().put(Buffer.from("orphan"));

    await harness.blobs().reapUnreferenced(LATER);

    expect(await harness.blobs().get(hash)).toBeNull();
  });

  it("leaves a blob stored too recently, which a visit still running may yet name", async () => {
    const { hash } = await harness.blobs().put(Buffer.from("just uploaded"));

    expect(await harness.blobs().reapUnreferenced(EARLIER)).not.toContain(hash);
  });

  it("keeps a file a line seeds into its runs", async () => {
    const { hash } = await harness.blobs().put(Buffer.from("template"));
    await definitions().put("line", "l", { ...LINE_WITH_TEMPLATE, files: { template: hash } });

    expect(await harness.blobs().reapUnreferenced(LATER)).not.toContain(hash);
  });

  it("keeps a file a visit still running has uploaded and not yet reported", async () => {
    const { hash } = await harness.blobs().put(Buffer.from("uploaded"));
    const { visitId } = await openEntryVisit();
    await harness.records().append(visitId, [{ kind: "produced", body: { name: "note", ref: hash }, occurredAt: new Date("2026-01-01T00:00:00Z") }]);

    expect(await harness.blobs().reapUnreferenced(LATER)).not.toContain(hash);
  });

  it("reaps note.md once the visit that uploaded it reported without naming it", async () => {
    const { visitId } = await openEntryVisit();
    const { hash } = await harness.blobs().putForVisit(visitId, Buffer.from("note.md"));
    await store().report(visitId, { outcome: "success", produced: {} });

    expect(await harness.blobs().reapUnreferenced(LATER)).toEqual([hash]);
  });

  it("reaps note.md once its run was cancelled with the uploading visit left open", async () => {
    const { runId, visitId } = await openEntryVisit();
    const { hash } = await harness.blobs().putForVisit(visitId, Buffer.from("note.md"));
    await store().cancel(runId, "no longer needed");

    expect(await harness.blobs().reapUnreferenced(LATER)).toEqual([hash]);
  });

  it("keeps note.md uploaded by a visit still open", async () => {
    const { visitId } = await openEntryVisit();
    await harness.blobs().putForVisit(visitId, Buffer.from("note.md"));

    expect(await harness.blobs().reapUnreferenced(LATER)).toEqual([]);
  });

  it("keeps note.md two visits uploaded while one of them is still open", async () => {
    const { visitId } = await openEntryVisit();
    const runId = await startReviewRunOn(store, "github.com/re-cinq/lore", "https://github.com/re-cinq/lore/pull/413");
    const { visit } = await store().openVisit(runId, "review", 1);
    await harness.blobs().putForVisit(visitId, Buffer.from("note.md"));
    await harness.blobs().putForVisit(visit.id, Buffer.from("note.md"));
    await store().report(visitId, { outcome: "success", produced: {} });

    expect(await harness.blobs().reapUnreferenced(LATER)).toEqual([]);
  });
}, { needs: ["blobs", "runs", "definitions", "records"] });
