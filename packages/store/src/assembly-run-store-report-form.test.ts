import { expect, it } from "vitest";
import { runScenarios } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";

describeOnEachStore("RunStore.report: the stored report's JSON form", (harness) => {
  const { store, openEntryVisit } = runScenarios(harness);

  it("is a no-op on an equal replay", async () => {
    const { visitId } = await openEntryVisit();

    await store().report(visitId, { outcome: "success" });
    await store().report(visitId, { outcome: "success" });

    expect((await store().visit(visitId))!.report).toEqual({ outcome: "success" });
  });

  it("accepts the same report twice when it carries an undefined sessionRef", async () => {
    const { visitId } = await openEntryVisit();
    const report = { sessionRef: undefined, outcome: "success" } as const;

    await store().report(visitId, report);

    expect(await store().report(visitId, report)).toMatchObject({ id: visitId, report: { outcome: "success" } });
  });

  it("returns the report with produced keys in jsonb order, shortest first", async () => {
    const { visitId } = await openEntryVisit();

    await store().report(visitId, {
      sessionRef: undefined,
      produced: { review_findings: "sha256-findings", review_verdict: "success" },
      outcome: "success",
    });
    const visit = await store().visit(visitId);

    expect(JSON.stringify(visit?.report)).toEqual(
      '{"outcome":"success","produced":{"review_verdict":"success","review_findings":"sha256-findings"}}',
    );
  });
}, { needs: ["runs", "definitions"] });
