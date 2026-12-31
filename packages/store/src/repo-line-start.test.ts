import { expect, it } from "vitest";
import { REVIEW_LINE, runScenarios, startItems } from "./assembly-run-store.fixtures.js";
import { withLineScope } from "./line-scope.js";
import { repoLineId } from "./repo-name.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { LineBody } from "./types.js";

const WIDGETS = "github.com/acme/widgets";
const OTHER = "github.com/acme/other";

const WIDGETS_LINE: LineBody = { ...REVIEW_LINE, nodes: [...REVIEW_LINE.nodes, { id: "extra" }], edges: [...REVIEW_LINE.edges, { from: "extra", to: "done", on: "always" }] };

describeOnEachStore("RunStore.start: a line scoped to a repository", (harness) => {
  const { store, definitions, seedReviewLine } = runScenarios(harness);

  async function seedWidgetsLine(): Promise<string> {
    await seedReviewLine();

    return (await definitions().put("repo_line", repoLineId("code-review", WIDGETS), WIDGETS_LINE)).hash;
  }

  async function floorWideHash(): Promise<string> {
    return (await definitions().latest("line", "code-review"))!.hash;
  }

  const startOn = (repo: string, lineHash?: string) => store().start({ lineId: "code-review", repo, startItems: startItems(), lineHash });

  it("starts acme/widgets on its own version of code-review and acme/other on the floor-wide one", async () => {
    const ownHash = await seedWidgetsLine();

    const widgets = await startOn(WIDGETS);
    const other = await startOn(OTHER);

    expect({ widgets: widgets.run.lineHash, other: other.run.lineHash }).toEqual({ widgets: ownHash, other: await floorWideHash() });
  });

  it("starts a repository spelled in capitals on its own version", async () => {
    const ownHash = await seedWidgetsLine();

    const { run } = await startOn("github.com/Acme/Widgets");

    expect(run.lineHash).toBe(ownHash);
  });

  it("starts a repository with no version of its own on the floor-wide one", async () => {
    await seedReviewLine();

    const { run } = await startOn(WIDGETS);

    expect(run.lineHash).toBe(await floorWideHash());
  });

  it("starts the repository on the floor-wide version once its own is archived, and the run opened before still reads its line", async () => {
    const ownHash = await seedWidgetsLine();
    const { run: before } = await startOn(WIDGETS);

    await definitions().archive("repo_line", repoLineId("code-review", WIDGETS));
    const { run: after } = await store().start({ lineId: "code-review", repo: WIDGETS, startItems: { ...startItems(), pr_url: { kind: "value", ref: "https://github.com/acme/widgets/pull/2", by: "start" } } });
    const { visit } = await store().openVisit(before.id, "review", 1);

    expect({ before: before.lineHash, after: after.lineHash, openedNode: visit.nodeId }).toEqual({ before: ownHash, after: await floorWideHash(), openedNode: "review" });
  });

  it("refuses to start acme/widgets on its own version once the floor-wide code-review is archived", async () => {
    await seedWidgetsLine();
    await definitions().archive("line", "code-review");

    await expect(startOn(WIDGETS)).rejects.toThrow('no line named "code-review"');
  });

  it("starts on a pinned hash of the repository's version", async () => {
    const ownHash = await seedWidgetsLine();

    const { run } = await startOn(WIDGETS, ownHash);

    expect(run.lineHash).toBe(ownHash);
  });

  it("refuses a pinned hash of an archived version of the repository", async () => {
    const ownHash = await seedWidgetsLine();

    await definitions().archive("repo_line", repoLineId("code-review", WIDGETS));

    await expect(startOn(WIDGETS, ownHash)).rejects.toThrow(`line "code-review" is archived`);
  });

  it("refuses a pinned version of acme/widgets once the floor-wide code-review is archived", async () => {
    const ownHash = await seedWidgetsLine();
    await definitions().archive("line", "code-review");

    await expect(startOn(WIDGETS, ownHash)).rejects.toThrow(new Error('no line named "code-review"'));
  });

  it("refuses a pinned version of acme/widgets that shares its hash with the archived floor-wide code-review", async () => {
    await seedReviewLine();
    const sharedHash = await floorWideHash();
    await definitions().put("repo_line", repoLineId("code-review", WIDGETS), REVIEW_LINE);
    await definitions().archive("line", "code-review");

    await expect(startOn(WIDGETS, sharedHash)).rejects.toThrow(new Error('no line named "code-review"'));
  });

  it("refuses a pinned floor-wide version of code-review as archived once the line is archived", async () => {
    await seedWidgetsLine();
    const pinnedHash = await floorWideHash();
    await definitions().archive("line", "code-review");

    await expect(startOn(WIDGETS, pinnedHash)).rejects.toThrow(new Error('line "code-review" is archived'));
  });

  it("starts a pinned version of acme/widgets once the archived code-review is put again with new nodes", async () => {
    const ownHash = await seedWidgetsLine();
    await definitions().archive("line", "code-review");
    await definitions().put("line", "code-review", { ...REVIEW_LINE, nodes: [...REVIEW_LINE.nodes, { id: "again" }], edges: [...REVIEW_LINE.edges, { from: "again", to: "done", on: "always" }] });

    const { run } = await startOn(WIDGETS, ownHash);

    expect(run.lineHash).toBe(ownHash);
  });

  it("starts a pinned older version of acme/widgets while code-review is live", async () => {
    const olderHash = await seedWidgetsLine();
    await definitions().put("repo_line", repoLineId("code-review", WIDGETS), REVIEW_LINE);

    const { run } = await startOn(WIDGETS, olderHash);

    expect(run.lineHash).toBe(olderHash);
  });

  it("starts a pinned older floor-wide version while code-review is live", async () => {
    await seedReviewLine();
    const olderHash = await floorWideHash();
    await definitions().put("line", "code-review", WIDGETS_LINE);

    const { run } = await startOn(WIDGETS, olderHash);

    expect(run.lineHash).toBe(olderHash);
  });

  it("refuses a pinned hash that is a version of neither", async () => {
    await seedWidgetsLine();

    await expect(startOn(WIDGETS, "sha256-nope")).rejects.toThrow(`"sha256-nope" is not a version of line "code-review"`);
  });
}, { needs: ["runs", "definitions"] });

describeOnEachStore("RunStore.hasOpenRunOfRepoLine", (harness) => {
  const { store, definitions, seedReviewLine } = runScenarios(harness);

  async function seedWidgetsLine(): Promise<void> {
    await seedReviewLine();
    await definitions().put("repo_line", repoLineId("code-review", WIDGETS), WIDGETS_LINE);
  }

  const startOn = (repo: string) => store().start({ lineId: "code-review", repo, startItems: startItems() });

  it("is true while acme/widgets has an open run on its own version", async () => {
    await seedWidgetsLine();
    await startOn(WIDGETS);

    expect(await store().hasOpenRunOfRepoLine("code-review", WIDGETS)).toBe(true);
  });

  it("is false while only acme/other has an open run on the floor-wide version", async () => {
    await seedWidgetsLine();
    await startOn(OTHER);

    expect(await store().hasOpenRunOfRepoLine("code-review", WIDGETS)).toBe(false);
  });

  it("is false while acme/widgets has an open run only on the floor-wide version", async () => {
    await seedReviewLine();
    await startOn(WIDGETS);
    await definitions().put("repo_line", repoLineId("code-review", WIDGETS), WIDGETS_LINE);

    expect(await store().hasOpenRunOfRepoLine("code-review", WIDGETS)).toBe(false);
  });

  it("is false once the run on the repository's version is cancelled", async () => {
    await seedWidgetsLine();
    const { run } = await startOn(WIDGETS);

    await store().cancel(run.id, "no longer needed");

    expect(await store().hasOpenRunOfRepoLine("code-review", "github.com/Acme/Widgets")).toBe(false);
  });
}, { needs: ["runs", "definitions"] });

describeOnEachStore("withLineScope", (harness) => {
  const { store, definitions, seedReviewLine } = runScenarios(harness);

  const startOn = (repo: string) => store().start({ lineId: "code-review", repo, startItems: startItems() });

  it("names acme/widgets as the scope of its run on its own version and leaves acme/other's run floor-wide", async () => {
    await seedReviewLine();
    await definitions().put("repo_line", repoLineId("code-review", WIDGETS), WIDGETS_LINE);
    const { run: widgets } = await startOn(WIDGETS);
    const { run: other } = await startOn(OTHER);

    const scoped = await withLineScope(definitions(), [widgets, other]);

    expect(scoped.map((run) => run.lineScope)).toEqual([WIDGETS, undefined]);
  });
}, { needs: ["runs", "definitions"] });
