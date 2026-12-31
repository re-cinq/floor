import { expect, it } from "vitest";
import { Refusal } from "@re-cinq/floor-assembly-lines";
import { FIXED_NOW, REVIEW_LINE, runScenarios, startItems } from "./assembly-run-store.fixtures.js";
import { seedingOn } from "./costs.fixtures.js";
import { describeOnEachStore, type StoreHarnessWith } from "./store-harness.fixtures.js";

type Harness = StoreHarnessWith<"runs" | "definitions" | "records" | "costs">;

async function cancelledReview(harness: Harness, records: unknown[] = []): Promise<{ runId: string; visitId: string }> {
  const ids = await runScenarios(harness).openEntryVisit();
  if (records.length > 0) await harness.records().append(ids.visitId, records.map((body) => ({ kind: "llm_call" as const, body, occurredAt: FIXED_NOW })));
  await harness.runs().cancel(ids.runId, "not needed");

  return ids;
}

async function missingCostEvents(harness: Harness, runId: string) {
  const events = await harness.events().listByRun(runId);

  return events.filter((event) => event.name === "internal.cost.missing");
}

async function missingCostVisits(harness: Harness, runId: string): Promise<unknown[]> {
  const raised = await missingCostEvents(harness, runId);

  return raised.map((event) => event.payload);
}

describeOnEachStore(
  "an agent visit closed by a start by hand",
  (harness) => {
    it("raises internal.cost.missing for the review visit with no llm_call record, and GET /costs counts that one", async () => {
      const { runId, visitId } = await cancelledReview(harness);

      await harness.runs().openVisitByHand(runId, "review", "ana");
      const [counted] = await harness.costs().summary({ runId }, "run");

      expect({ raised: await missingCostVisits(harness, runId), missing: counted.visitsMissingCost }).toMatchObject({
        raised: [{ runId, lineId: "code-review", visitId, nodeId: "review" }],
        missing: 1,
      });
    });

    it("raises it when the only llm_call states 10 input tokens and no costUsd", async () => {
      const { runId, visitId } = await cancelledReview(harness, [{ usage: { input_tokens: 10 } }]);

      await harness.runs().openVisitByHand(runId, "review", "ana");

      expect(await missingCostVisits(harness, runId)).toMatchObject([{ visitId }]);
    });

    it("raises one for each of the two review branches it closes", async () => {
      const { runId, visitId } = await runScenarios(harness).openEntryVisit();
      const { visit: branch } = await harness.runs().openVisit(runId, "review", 1, 1);
      await harness.runs().cancel(runId, "not needed");

      await harness.runs().openVisitByHand(runId, "review", "ana");
      const raised = await missingCostEvents(harness, runId);

      expect(raised.map((event) => event.dedupeKey).sort()).toEqual([`internal.cost.missing:${visitId}`, `internal.cost.missing:${branch.id}`].sort());
    });

    it("has raised it once, and still once after the worker reports cancelled", async () => {
      const { runId, visitId } = await cancelledReview(harness);

      await harness.runs().openVisitByHand(runId, "review", "ana");
      const closed = await missingCostEvents(harness, runId);
      await harness.runs().report(visitId, { outcome: "cancelled" });
      const reported = await missingCostEvents(harness, runId);

      expect([closed.length, reported.length]).toEqual([1, 1]);
    });

    it("raises nothing when the closed visit's llm_call states 0.0125 USD", async () => {
      const { runId } = await cancelledReview(harness, [{ costUsd: 0.0125 }]);

      await harness.runs().openVisitByHand(runId, "review", "ana");

      expect(await missingCostVisits(harness, runId)).toEqual([]);
    });

    it("raises nothing for an agent visit left open when another node of an open run is started", async () => {
      const { runId } = await runScenarios(harness).openEntryVisit();

      await harness.runs().openVisitByHand(runId, "retrospective", "ana");

      expect(await missingCostVisits(harness, runId)).toEqual([]);
    });

    it("raises nothing for a human visit closed by the start", async () => {
      await seedingOn(harness).seedHumanLine();
      const { run } = await harness.runs().start({ lineId: "human-line", repo: null, startItems: {} });
      await harness.runs().openVisit(run.id, "approve", 1);
      await harness.runs().cancel(run.id, "not needed");

      await harness.runs().openVisitByHand(run.id, "approve", "ana");

      expect(await missingCostVisits(harness, run.id)).toEqual([]);
    });

    it("raises nothing when the start is refused because another run is open on the pull request", async () => {
      const { runId } = await cancelledReview(harness);
      await harness.runs().start({ lineId: "code-review", repo: "github.com/re-cinq/lore", startItems: startItems() });

      const refused = await harness.runs().openVisitByHand(runId, REVIEW_LINE.entry, "ana").catch((error: unknown) => error);

      expect({ refused, raised: await missingCostVisits(harness, runId) }).toEqual({ refused: expect.any(Refusal), raised: [] });
    });
  },
  { needs: ["runs", "definitions", "records", "costs"] },
);
