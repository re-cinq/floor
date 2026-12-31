import { expect, it } from "vitest";
import { runScenarios } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { LineBody, StationBody } from "./types.js";

const BASE_URL = "http://floor.test";
const LATER = new Date("2100-01-01T00:00:00Z");
const REPO = "github.com/re-cinq/lore";

const MAKER: StationBody = {
  kind: "service",
  outcomes: ["success"],
  needs: [],
  produces: [{ name: "items", kind: "value" }, { name: "doc", kind: "file" }, { name: "draft", kind: "file" }, { name: "results", kind: "value" }],
};

const EDITOR: StationBody = {
  kind: "service",
  outcomes: ["success"],
  needs: [
    { name: "workspace", kind: "git" },
    { name: "doc", kind: "file" },
    { name: "plan", kind: "file" },
    { name: "notes", kind: "file", optional: true },
    { name: "item", kind: "value" },
  ],
  produces: [
    { name: "doc", kind: "file" },
    { name: "draft", kind: "file" },
    { name: "notes", kind: "file" },
    { name: "repo", kind: "value" },
    { name: "item", kind: "value" },
    { name: "result", kind: "value" },
  ],
};

const MERGER: StationBody = { kind: "service", outcomes: ["success"], needs: [{ name: "results", kind: "value", collect: "result" }], produces: [] };

const LINE: LineBody = {
  entry: "make",
  exit: "done",
  args: { repo: { kind: "git" } },
  nodes: [
    { id: "make", station: "maker", fanout: { over: "items", to: "edit" } },
    { id: "edit", station: "editor", bind: { workspace: "repo", plan: "draft" } },
    { id: "merge", station: "merger" },
    { id: "done" },
  ],
  edges: [
    { from: "make", to: "edit", on: "success" },
    { from: "edit", to: "merge", on: "success" },
    { from: "merge", to: "done", on: "success" },
  ],
};

describeOnEachStore("BriefSource.briefFor, after the bag has moved on", (harness) => {
  const { store, definitions } = runScenarios(harness);
  const { briefs, blobs } = harness;

  async function stored(contents: string): Promise<string> {
    const { hash } = await blobs().put(Buffer.from(contents));

    return hash;
  }

  async function bothBranchesOpen() {
    await definitions().put("station", "maker", MAKER);
    await definitions().put("station", "editor", EDITOR);
    await definitions().put("station", "merger", MERGER);
    await definitions().put("line", "editing", LINE);
    const [doc, draft] = await Promise.all([stored("doc as made"), stored("draft as made")]);
    const { run } = await store().start({ lineId: "editing", repo: REPO, startItems: { repo: { kind: "git", ref: `${REPO}@main`, by: "start", sha: "9e1f" } } });
    const { visit: made } = await store().openVisit(run.id, "make", 1);

    await store().report(made.id, { outcome: "success", produced: { items: JSON.stringify(["first", "second"]), doc, draft } });
    const { visit: first } = await store().openVisit(run.id, "edit", 1, 0);
    const { visit: second } = await store().openVisit(run.id, "edit", 1, 1);

    return { runId: run.id, firstId: first.id, secondId: second.id, doc, draft };
  }

  async function needOf(visitId: string, name: string) {
    const brief = await briefs().briefFor(visitId, BASE_URL);

    return brief?.needs.find((need) => need.name === name);
  }

  it("gives branch 1 no notes, empty when it opened, after branch 0 produced notes", async () => {
    const { firstId, secondId } = await bothBranchesOpen();

    await store().report(firstId, { outcome: "success", produced: { notes: await stored("late notes") } });

    expect(await needOf(secondId, "notes")).toBeUndefined();
  });

  it("gives branch 1 the doc blob it opened with after branch 0 reported a new doc", async () => {
    const { firstId, secondId, doc } = await bothBranchesOpen();

    await store().report(firstId, { outcome: "success", produced: { doc: await stored("doc by branch 0") } });

    expect(await needOf(secondId, "doc")).toEqual({ name: "doc", kind: "file", path: "doc", url: `${BASE_URL}/blobs/${doc}` });
  });

  it("gives branch 1 plan, bound to draft, the blob it opened with after branch 0 reported a new draft", async () => {
    const { firstId, secondId, draft } = await bothBranchesOpen();

    await store().report(firstId, { outcome: "success", produced: { draft: await stored("draft by branch 0") } });

    expect(await needOf(secondId, "plan")).toEqual({ name: "plan", kind: "file", path: "plan", url: `${BASE_URL}/blobs/${draft}` });
  });

  it("gives branch 1 the workspace at sha 9e1f after branch 0 reported another repo", async () => {
    const { firstId, secondId } = await bothBranchesOpen();

    await store().report(firstId, { outcome: "success", produced: { repo: "github.com/re-cinq/other@main" } });

    expect(await needOf(secondId, "workspace")).toEqual({
      name: "workspace",
      kind: "git",
      path: "workspace",
      repoUrl: "https://github.com/re-cinq/lore",
      ref: "9e1f",
      access: "read",
    });
  });

  it('gives branch 1 the item "second" after branch 0 reported an item of its own', async () => {
    const { firstId, secondId } = await bothBranchesOpen();

    await store().report(firstId, { outcome: "success", produced: { item: "rewritten" } });

    expect(await needOf(secondId, "item")).toEqual({ name: "item", kind: "value", value: "second" });
  });

  it('gives the join the collected results ["a","b"] after a later visit produced results', async () => {
    const { runId, firstId, secondId } = await bothBranchesOpen();

    await store().report(firstId, { outcome: "success", produced: { result: "a" } });
    await store().report(secondId, { outcome: "success", produced: { result: "b" } });
    const { visit: merge } = await store().openVisit(runId, "merge", 1);
    const { visit: again } = await store().openVisitByHand(runId, "make", "ana");

    await store().report(again.id, { outcome: "success", produced: { results: "later" } });

    expect(await needOf(merge.id, "results")).toEqual({ name: "results", kind: "value", value: '["a","b"]' });
  });

  it("gives a visit whose row holds only texts the doc the bag holds now", async () => {
    const { firstId, secondId } = await bothBranchesOpen();
    const newer = await stored("doc by branch 0");

    await harness.keepOnlyNeedTexts(secondId);
    await store().report(firstId, { outcome: "success", produced: { doc: newer } });

    expect(await needOf(secondId, "doc")).toEqual({ name: "doc", kind: "file", path: "doc", url: `${BASE_URL}/blobs/${newer}` });
  });

  it("keeps the doc blob branch 1 was given through a reap, after branch 0 replaced it", async () => {
    const { firstId, doc } = await bothBranchesOpen();

    await store().report(firstId, { outcome: "success", produced: { doc: await stored("doc by branch 0") } });

    expect(await blobs().reapUnreferenced(LATER)).not.toContain(doc);
  });
}, { needs: ["runs", "definitions", "briefs", "blobs"] });
