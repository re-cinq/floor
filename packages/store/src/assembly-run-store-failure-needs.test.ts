import { expect, it } from "vitest";
import { REVIEW_LINE, REVIEW_STATION, REVIEWER_AGENT_DEFINITION, runScenarios, startItems } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { Item, LineBody, NeedSpec, StationBody } from "./types.js";

const REPO = "github.com/re-cinq/lore";
const PREVIOUS_ERROR: NeedSpec = { name: "previous_error", kind: "value" };
const PREVIOUS_FAILURES: NeedSpec = { name: "previous_failures", kind: "value" };
const FIRST_NEEDS = { workspace: "github.com/re-cinq/lore@main@9e1f", pr_url: "https://github.com/re-cinq/lore/pull/412" };

const BOUND_LINE: LineBody = {
  ...REVIEW_LINE,
  nodes: REVIEW_LINE.nodes.map((node) => (node.id === "review" ? { ...node, bind: { workspace: "repo", why: "previous_error" } } : node)),
};

const SEEDED_ERROR_LINE: LineBody = { ...REVIEW_LINE, args: { ...REVIEW_LINE.args, previous_error: { kind: "value" } } };

const TWO_REVIEWS_LINE: LineBody = {
  ...REVIEW_LINE,
  nodes: [...REVIEW_LINE.nodes, { id: "second", station: "review", bind: { workspace: "repo" } }],
  edges: [...REVIEW_LINE.edges, { from: "review", to: "second", on: "failed" }, { from: "second", to: "done", on: "always" }],
};

function reviewNeeding(...extra: NeedSpec[]): StationBody {
  return { ...REVIEW_STATION, needs: [...REVIEW_STATION.needs, ...extra] };
}

describeOnEachStore("RunStore: a required need the floor fills after a failure", (harness) => {
  const { store, definitions, seedReviewLine } = runScenarios(harness);

  async function startReview(station: StationBody, line: LineBody = REVIEW_LINE, extra: Record<string, Item> = {}): Promise<string> {
    await seedReviewLine(line, REVIEWER_AGENT_DEFINITION);
    await definitions().put("station", "review", station);
    const { run } = await store().start({ lineId: "code-review", repo: REPO, startItems: { ...startItems(), ...extra } });

    return run.id;
  }

  async function needsOrRefusal(runId: string, iteration: number): Promise<Record<string, string> | string> {
    return store()
      .openVisit(runId, "review", iteration)
      .then(
        ({ visit }) => visit.brief.needs,
        (error: Error) => error.message,
      );
  }

  async function failFirstVisit(runId: string, error: string | undefined): Promise<void> {
    await store().openVisit(runId, "review", 1);
    const [first] = await store().visits(runId);

    await store().report(first!.id, { outcome: "failed", error });
  }

  async function retryNeeds(need: NeedSpec, error: string | undefined, line: LineBody = REVIEW_LINE, extra: Record<string, Item> = {}) {
    const runId = await startReview(REVIEW_STATION, line, extra);

    await failFirstVisit(runId, error);
    await definitions().put("station", "review", reviewNeeding(need));

    return needsOrRefusal(runId, 2);
  }

  it.each([PREVIOUS_ERROR, PREVIOUS_FAILURES])("opens the first visit with no $name", async (need) => {
    const runId = await startReview(reviewNeeding(need));

    expect(await needsOrRefusal(runId, 1)).toEqual(FIRST_NEEDS);
  });

  it('opens the first visit with an optional "previous_error"', async () => {
    const runId = await startReview(reviewNeeding({ ...PREVIOUS_ERROR, optional: true }));

    expect(await needsOrRefusal(runId, 1)).toEqual(FIRST_NEEDS);
  });

  it('opens "second" with no previous_error after "lint failed" at the node "review"', async () => {
    const runId = await startReview(REVIEW_STATION, TWO_REVIEWS_LINE);

    await failFirstVisit(runId, "lint failed");
    await definitions().put("station", "review", reviewNeeding(PREVIOUS_ERROR));
    const { visit } = await store().openVisit(runId, "second", 1);

    expect(visit.brief.needs).toEqual(FIRST_NEEDS);
  });

  it("opens the first visit of a service station with no previous_error", async () => {
    const runId = await startReview({ ...reviewNeeding(PREVIOUS_ERROR), kind: "service", agentDefinition: undefined });

    expect(await needsOrRefusal(runId, 1)).toEqual(FIRST_NEEDS);
  });

  it.each([PREVIOUS_ERROR, PREVIOUS_FAILURES])('opens the retry with "lint failed" as $name', async (need) => {
    expect(await retryNeeds(need, "lint failed")).toMatchObject({ [need.name]: "lint failed" });
  });

  it("opens the retry with no previous_error after a failure that named no error", async () => {
    expect(await retryNeeds(PREVIOUS_ERROR, undefined)).toEqual(FIRST_NEEDS);
  });

  it('opens the first visit with no "why" bound as previous_error', async () => {
    const runId = await startReview(reviewNeeding({ name: "why", kind: "value" }), BOUND_LINE);

    expect(await needsOrRefusal(runId, 1)).toEqual(FIRST_NEEDS);
  });

  it('opens the retry with "lint failed" as "why" bound as previous_error', async () => {
    expect(await retryNeeds({ name: "why", kind: "value" }, "lint failed", BOUND_LINE)).toMatchObject({ why: "lint failed" });
  });

  it("names only ticket when ticket, previous_error and previous_failures are all empty", async () => {
    const runId = await startReview(reviewNeeding(PREVIOUS_ERROR, PREVIOUS_FAILURES, { name: "ticket", kind: "value" }));

    expect(await needsOrRefusal(runId, 1)).toEqual('node "review": missing required need(s) ticket');
  });

  it('opens the first visit with the start argument "seeded" as previous_error', async () => {
    const runId = await startReview(reviewNeeding(PREVIOUS_ERROR), SEEDED_ERROR_LINE, { previous_error: { kind: "value", ref: "seeded", by: "start" } });

    expect(await needsOrRefusal(runId, 1)).toMatchObject({ previous_error: "seeded" });
  });

  it('opens the retry with the earlier error over the start argument "seeded"', async () => {
    const extra: Record<string, Item> = { previous_error: { kind: "value", ref: "seeded", by: "start" } };

    expect(await retryNeeds(PREVIOUS_ERROR, "lint failed", SEEDED_ERROR_LINE, extra)).toMatchObject({ previous_error: "lint failed" });
  });
}, { needs: ["runs", "definitions"] });
