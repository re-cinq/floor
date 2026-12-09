import { expect, it } from "vitest";
import { floorVisitsOf } from "./floor-visits.js";
import type { FloorVisits } from "./floor-brief-route.js";
import { SERVICE_LINE_COLLECTION } from "./test-run.fixtures.js";
import { WRITES_DRAFT } from "./fake-agents.fixtures.js";
import { idleServiceLine, withTestRunSetup, type TestRunSetup } from "./test-run-session.fixtures.js";
import type { TestRunSession } from "./test-run-session.js";

const withServiceRuns = (runCount: number, body: (floor: FloorVisits, runs: TestRunSession[]) => Promise<void>) =>
  withTestRunSetup(
    WRITES_DRAFT,
    async (setup: TestRunSetup) => {
      const runs: TestRunSession[] = [];

      for (let started = 0; started < runCount; started += 1) runs.push(await idleServiceLine(setup));

      const { testRuns } = setup.context;

      runs.forEach((run) => testRuns.set(run.id, run));
      await body(floorVisitsOf(testRuns), runs);
    },
    SERVICE_LINE_COLLECTION,
  );

const floorVisitIdOf = (run: TestRunSession): string => {
  const [visit] = run.state().visits;

  return visit.floorVisitId!;
};

const endingOf = (floor: FloorVisits, floorVisitId: string) => {
  const { ended, visit } = floor.visitOf(floorVisitId)!;

  return { ended, report: visit.report };
};

it("finds nothing for floor visit id 6f1c2a9e-0d4b-4e7a-9c35-8b2d1e5f7a40 that no run holds", async () => {
  await withServiceRuns(1, async (floor) => {
    expect(floor.visitOf("6f1c2a9e-0d4b-4e7a-9c35-8b2d1e5f7a40")).toEqual(undefined);
  });
}, 10_000);

it("finds the waiting build visit of a service-line run by its floor visit id, not ended", async () => {
  await withServiceRuns(1, async (floor, [run]) => {
    const [stateVisit] = run.state().visits;
    const visit = { ...stateVisit, dispatch: undefined };

    expect(floor.visitOf(floorVisitIdOf(run))).toEqual({
      run: expect.objectContaining({ line: expect.objectContaining({ id: "service-line" }) }),
      runId: run.id,
      runFolder: run.state().folder,
      permission: "acceptEdits",
      visit,
      ended: false,
    });
  });
}, 10_000);

it("finds the build visit in the second of two service-line runs", async () => {
  await withServiceRuns(2, async (floor, [, second]) => {
    const floorVisitId = floorVisitIdOf(second);
    const { runId, visit } = floor.visitOf(floorVisitId)!;

    expect({ runId, visitId: visit.floorVisitId }).toEqual({ runId: second.id, visitId: floorVisitId });
  });
}, 10_000);

it("reads the build visit as ended once a person answers it with outcome success", async () => {
  await withServiceRuns(1, async (floor, [run]) => {
    await run.report("001-build-1", { outcome: "success", produced: {} });

    expect(endingOf(floor, floorVisitIdOf(run))).toEqual({ ended: true, report: { outcome: "success" } });
  });
}, 10_000);

it("reads the waiting build visit as ended once its run is stopped", async () => {
  await withServiceRuns(1, async (floor, [run]) => {
    await run.cancel();

    expect(endingOf(floor, floorVisitIdOf(run))).toEqual({ ended: true, report: null });
  });
}, 10_000);
