import { chmodSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SERVICE_EVENT_COLLECTION, SERVICE_LINE_COLLECTION } from "./test-run.fixtures.js";
import { WRITES_DRAFT } from "./fake-agents.fixtures.js";
import { idleServiceLine, RUN_FOLDER, startReviewLoopOnTides, withTestRunSetup } from "./test-run-session.fixtures.js";

const answerServiceVisit = async (session: Awaited<ReturnType<typeof idleServiceLine>>) => {
  await session.report("001-build-1", { outcome: "success", produced: {} });
  await session.idle();
};

type ServiceSession = Awaited<ReturnType<typeof idleServiceLine>>;

const dispatchesOf = (session: ServiceSession) => {
  const { visits } = session.state();

  return visits.map(({ id, dispatch }) => [id, dispatch]);
};

const withIdleServiceLine = (body: (session: ServiceSession) => Promise<void>) =>
  withTestRunSetup(WRITES_DRAFT, async (setup) => body(await idleServiceLine(setup)), SERVICE_LINE_COLLECTION);

const abortFor = (visitId: string | undefined) => ({
  id: expect.any(String),
  name: "station_run.abort",
  tags: ["station:builder"],
  attempts: 0,
  payload: { visitId },
});

describe("a test run's service visit", () => {
  it("settles service-line as finished with 001-build-1 success when a person reports success for the service visit", async () => {
    await withTestRunSetup(
      WRITES_DRAFT,
      async (setup) => {
        const session = await idleServiceLine(setup);

        await answerServiceVisit(session);

        expect(session.state()).toMatchObject({
          status: "settled",
          ending: { outcome: "finished" },
          visits: [{ id: "001-build-1", report: { outcome: "success" } }],
        });
      },
      SERVICE_LINE_COLLECTION,
    );
  }, 10_000);

  it("opens a station_run.dispatch tagged station:builder for the waiting service visit of service-line", async () => {
    await withTestRunSetup(
      WRITES_DRAFT,
      async (setup) => {
        await idleServiceLine(setup);
        const { testFloor } = setup.context;

        expect(testFloor.claim(["station:builder"], 10)).toEqual([
          {
            id: expect.any(String),
            name: "station_run.dispatch",
            tags: ["station:builder"],
            attempts: 0,
            payload: { visitId: expect.stringMatching(/^[0-9a-f-]{36}$/) },
          },
        ]);
      },
      SERVICE_LINE_COLLECTION,
    );
  }, 10_000);

  it("shows the service visit dispatch claimed by worker-7 at the queue clock once worker-7 claims station:builder", async () => {
    await withTestRunSetup(
      WRITES_DRAFT,
      async (setup) => {
        const session = await idleServiceLine(setup);

        const { testFloor } = setup.context;

        testFloor.claim(["station:builder"], 1, "worker-7");

        expect(session.state().visits).toMatchObject([
          { id: "001-build-1", dispatch: { tag: "station:builder", claimedAt: "2026-11-27T14:12:30.000Z", claimedBy: "worker-7" } },
        ]);
      },
      SERVICE_LINE_COLLECTION,
    );
  }, 10_000);

  it("hands the worker a station_run.abort instead of the dispatch once a person answers the service visit", async () => {
    await withTestRunSetup(
      WRITES_DRAFT,
      async (setup) => {
        const session = await idleServiceLine(setup);
        await answerServiceVisit(session);
        const { testFloor } = setup.context;
        const [visit] = session.state().visits;

        expect(testFloor.claim(["station:builder"], 10)).toEqual([
          abortFor(visit.floorVisitId),
        ]);
      },
      SERVICE_LINE_COLLECTION,
    );
  }, 10_000);

  it("hands the worker a station_run.abort once a run waiting at its service visit is cancelled", async () => {
    await withTestRunSetup(
      WRITES_DRAFT,
      async (setup) => {
        const session = await idleServiceLine(setup);
        await session.cancel();
        const { testFloor } = setup.context;
        const [visit] = session.state().visits;

        expect(testFloor.claim(["station:builder"], 10)).toEqual([abortFor(visit.floorVisitId)]);
      },
      SERVICE_LINE_COLLECTION,
    );
  }, 10_000);

  it("refuses a second success for the service visit with 'visit 001-build-1 has already reported success' and holds one abort", async () => {
    await withTestRunSetup(
      WRITES_DRAFT,
      async (setup) => {
        const session = await idleServiceLine(setup);
        const { testFloor } = setup.context;
        await answerServiceVisit(session);
        const refusal = await session.report("001-build-1", { outcome: "failed", produced: {} }).then(
          () => "reported",
          (thrown: Error) => thrown.message,
        );
        const [visit] = session.state().visits;

        expect({ refusal, claimed: testFloor.claim(["station:builder"], 10) }).toEqual({
          refusal: "visit 001-build-1 has already reported success",
          claimed: [abortFor(visit.floorVisitId)],
        });
      },
      SERVICE_LINE_COLLECTION,
    );
  }, 10_000);

  it("keeps the dispatch open when a picked file that is not on disk refuses the answer", async () => {
    await withTestRunSetup(
      WRITES_DRAFT,
      async (setup) => {
        const session = await idleServiceLine(setup);
        const { testFloor } = setup.context;
        const answer = { outcome: "success", produced: {}, files: { digest: { picked: join(setup.workspace, "nowhere", "digest.md") } } };
        const refusal = await session.report("001-build-1", answer).then(
          () => "reported",
          (thrown: Error) => thrown.message,
        );

        expect({ refused: refusal.endsWith("is not on disk"), claimed: testFloor.claim(["station:builder"], 10) }).toEqual({
          refused: true,
          claimed: [{ id: expect.any(String), name: "station_run.dispatch", tags: ["station:builder"], attempts: 0, payload: { visitId: expect.any(String) } }],
        });
      },
      SERVICE_LINE_COLLECTION,
    );
  }, 10_000);

  it("hands the worker one station_run.abort once the event build.done with status ok answers the service visit", async () => {
    await withTestRunSetup(
      WRITES_DRAFT,
      async (setup) => {
        const session = await idleServiceLine(setup);
        const { testFloor } = setup.context;

        await session.event({ name: "build.done", payload: { status: "ok" } });
        await session.idle();

        const [visit] = session.state().visits;

        expect(testFloor.claim(["station:builder"], 10)).toEqual([abortFor(visit.floorVisitId)]);
      },
      SERVICE_EVENT_COLLECTION,
    );
  }, 10_000);

  it.skipIf(process.getuid?.() === 0)("hands the worker one station_run.abort when the run settles as error because the visit record of 001-build-1 cannot be written", async () => {
    await withTestRunSetup(
      WRITES_DRAFT,
      async (setup) => {
        const visitFolder = join(setup.workspace, RUN_FOLDER.replace("review-loop", "service-line"), "visits", "001-build-1");
        const session = await idleServiceLine(setup);
        const { testFloor } = setup.context;

        chmodSync(visitFolder, 0o555);

        try {
          await answerServiceVisit(session);

          const { ending, visits } = session.state();
          const [visit] = visits;

          expect({ outcome: ending?.outcome, claimed: testFloor.claim(["station:builder"], 10) }).toEqual({
            outcome: "error",
            claimed: [abortFor(visit.floorVisitId)],
          });
        } finally {
          chmodSync(visitFolder, 0o755);
        }
      },
      SERVICE_LINE_COLLECTION,
    );
  }, 10_000);

  it("opens no dispatch for the agent and human visits of review-loop", async () => {
    await withTestRunSetup(WRITES_DRAFT, async (setup) => {
      const session = await startReviewLoopOnTides(setup);
      await session.idle();
      const { testFloor } = setup.context;

      expect(testFloor.claim(["station:draft-writer", "station:reviewer"], 10)).toEqual([]);
    });
  }, 10_000);

  it("carries no dispatch on the agent visit 001-write-1 and the human visit 002-review-1 of review-loop", async () => {
    await withTestRunSetup(WRITES_DRAFT, async (setup) => {
      const session = await startReviewLoopOnTides(setup);
      await session.idle();

      expect(dispatchesOf(session)).toEqual([
        ["001-write-1", undefined],
        ["002-review-1", undefined],
      ]);
    });
  }, 10_000);

  it("carries no dispatch on 001-build-1 once a person reports success for it", async () => {
    await withIdleServiceLine(async (session) => {
      await answerServiceVisit(session);

      expect(dispatchesOf(session)).toEqual([["001-build-1", undefined]]);
    });
  }, 10_000);

  it("offers no actions once the run waiting at 001-build-1 is cancelled", async () => {
    await withIdleServiceLine(async (session) => {
      await session.cancel();

      expect(session.state().actions).toEqual({});
    });
  }, 10_000);

  it("carries no dispatch on 001-build-1 once the run waiting at it is cancelled", async () => {
    await withIdleServiceLine(async (session) => {
      await session.cancel();

      expect(dispatchesOf(session)).toEqual([["001-build-1", undefined]]);
    });
  }, 10_000);

  it("keeps dispatch tag station:builder on 001-build-1 when the outcome exploded, which builder does not declare, is refused", async () => {
    await withIdleServiceLine(async (session) => {
      await session.report("001-build-1", { outcome: "exploded", produced: {} }).catch(() => undefined);

      expect(dispatchesOf(session)).toEqual([["001-build-1", { tag: "station:builder" }]]);
    });
  }, 10_000);

  it("carries exactly the dispatch tag station:builder on 001-build-1 while no worker has claimed it", async () => {
    await withIdleServiceLine(async (session) => {
      expect(dispatchesOf(session)).toEqual([["001-build-1", { tag: "station:builder" }]]);
    });
  }, 10_000);
});
