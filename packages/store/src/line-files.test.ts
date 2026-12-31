import { expect, it } from "vitest";
import { runScenarios } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { Item, LineBody, Run, StationBody } from "./types.js";

const REVIEWER_STATION: StationBody = { kind: "human", outcomes: ["success"], needs: [{ name: "plan", kind: "file" }], produces: [] };

function lineWithFile(hash: string, start?: LineBody["start"]): LineBody {
  return {
    entry: "review",
    exit: "done",
    start,
    args: {},
    files: { plan: hash },
    nodes: [{ id: "review", station: "reviewer" }, { id: "done" }],
    edges: [{ from: "review", to: "done", on: "success" }],
  };
}

describeOnEachStore("RunStore.start: a line's files", (harness) => {
  const { store, definitions } = runScenarios(harness);

  async function seedLineWithFile(hash: string): Promise<void> {
    await definitions().put("line", "with-file", lineWithFile(hash));
    await definitions().put("station", "reviewer", REVIEWER_STATION);
  }

  async function startedRunWithFile(): Promise<{ hash: string; run: Run }> {
    const { hash } = await harness.blobs().put(Buffer.from("plan text"));

    await seedLineWithFile(hash);
    const { run } = await store().start({ lineId: "with-file", repo: "r", startItems: {} });

    return { hash, run };
  }

  it("seeds a line's file into the bag as a file item by \"line\"", async () => {
    const { hash, run } = await startedRunWithFile();

    const bag = await store().bag(run.id);

    expect(bag.plan).toEqual({ kind: "file", ref: hash, by: "line" });
  });

  it("lets the caller's start item of the same name win over the line's file", async () => {
    const { hash } = await harness.blobs().put(Buffer.from("plan text"));
    await seedLineWithFile(hash);

    const { run } = await store().start({ lineId: "with-file", repo: "r", startItems: { plan: { kind: "value", ref: "override", by: "start" } } });
    const bag = await store().bag(run.id);

    expect(bag.plan).toEqual({ kind: "value", ref: "override", by: "start" });
  });

  it("refuses a start naming a file hash the blobs table does not hold", async () => {
    await seedLineWithFile("sha256-missing");

    await expect(store().start({ lineId: "with-file", repo: "r", startItems: {} })).rejects.toThrow(/file "plan" names blob "sha256-missing"/);
  });

  it("refuses a start naming \"notes\" alone when the caller replaces \"plan\" and both blobs are missing", async () => {
    await definitions().put("line", "two-files", { ...lineWithFile("sha256-missing-plan"), files: { plan: "sha256-missing-plan", notes: "sha256-missing-notes" } });
    await definitions().put("station", "reviewer", REVIEWER_STATION);

    const starting = store().start({ lineId: "two-files", repo: "r", startItems: { plan: { kind: "value", ref: "override", by: "start" } } });

    await expect(starting).rejects.toThrow(new Error('file "notes" names blob "sha256-missing-notes", which does not exist'));
  });

  it("refuses a start naming \"constructor\" when its blob is missing and the caller replaces no file", async () => {
    await definitions().put("line", "with-constructor", { ...lineWithFile("sha256-missing"), files: { constructor: "sha256-missing" } });
    await definitions().put("station", "reviewer", REVIEWER_STATION);

    const starting = store().start({ lineId: "with-constructor", repo: "r", startItems: {} });

    await expect(starting).rejects.toThrow(new Error('file "constructor" names blob "sha256-missing", which does not exist'));
  });

  async function bagReplacingMissingFile(plan: Item): Promise<Record<string, Item>> {
    await seedLineWithFile("sha256-missing");
    const { run } = await store().start({ lineId: "with-file", repo: "r", startItems: { plan } });

    return store().bag(run.id);
  }

  it("starts with the caller's value \"override\" when it replaces a file whose blob is missing", async () => {
    const bag = await bagReplacingMissingFile({ kind: "value", ref: "override", by: "start" });

    expect(bag.plan).toEqual({ kind: "value", ref: "override", by: "start" });
  });

  it("starts with the caller's held file \"new plan\" when it replaces a file whose blob is missing", async () => {
    const { hash } = await harness.blobs().put(Buffer.from("new plan"));

    const bag = await bagReplacingMissingFile({ kind: "file", ref: hash, by: "start" });

    expect(bag.plan).toEqual({ kind: "file", ref: hash, by: "start" });
  });

  it("opens a station's brief with /blobs/<hash> for a need matching the file's name", async () => {
    const { hash, run } = await startedRunWithFile();

    const { visit } = await store().openVisit(run.id, "review", 1);
    const needs = visit.brief.needs;

    expect(needs.plan).toBe(`/blobs/${hash}`);
  });
}, { needs: ["runs", "definitions", "blobs"] });

describeOnEachStore("OutsideEvents.startLines: a line's files", (harness) => {
  it("seeds a line's file into the bag of a run started by an event", async () => {
    const { hash } = await harness.blobs().put(Buffer.from("plan text"));

    await harness.definitions().put("line", "event-line", lineWithFile(hash, { on: ["e"], args: {} }));
    await harness.definitions().put("station", "reviewer", REVIEWER_STATION);

    const [started] = await harness.outside().startLines({ name: "e", payload: { repo: "github.com/re-cinq/lore" } });
    const bag = await harness.runs().bag(started!.run.id);

    expect(bag.plan).toEqual({ kind: "file", ref: hash, by: "line" });
  });
}, { needs: ["runs", "definitions", "blobs", "outside"] });
