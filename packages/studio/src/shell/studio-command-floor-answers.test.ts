import { afterEach, describe, expect, it, vi } from "vitest";
import type { TestRunState } from "../test-run/test-run-state.js";
import { closeStarted, type recordingClient } from "./studio-command.fixtures.js";
import { answerOf, embeddedPage, KEYED_ENUM_DIGEST_COLLECTION, settledRun, waitingRun } from "./studio-command-floor-test-start.fixtures.js";

const TEST_TIMEOUT_MS = 15000;

type Client = ReturnType<typeof recordingClient>;

async function reportedBuildAnswers(client: Client, reports: Record<string, unknown>[]): Promise<{ run: string; visit: string; answers: unknown }> {
  const { run, visit } = await waitingRun(client);

  const [first, ...later] = reports;

  client.send({ id: "r0", type: "test.report", run, visit, ...first });
  await answerOf(client, "r0");
  await stateWhereReported(client, run, visit);

  for (const [index, report] of later.entries()) {
    client.send({ id: `e${index}`, type: "test.event", run, event: "station_run.reported", payload: { visitId: visit, report } });
    await answerOf(client, `e${index}`);
  }

  client.send({ id: "a1", type: "test.answers", line: "service-line", node: "build" });

  return { run, visit, answers: await answerOf(client, "a1") };
}

async function stateWhereReported(client: Client, run: string, visitId: string): Promise<TestRunState> {
  const isReported = (frame: { run: string; state: TestRunState }): boolean => frame.run === run && hasReportedVisit(frame.state, visitId);
  const seen = client.frames.find((frame) => frame.type === "test.changed" && isReported(frame));

  if (seen?.type === "test.changed") return seen.state as TestRunState;
  const changed = await client.nextOfType("test.changed");

  return isReported(changed) ? (changed.state as TestRunState) : stateWhereReported(client, run, visitId);
}

function hasReportedVisit({ visits }: TestRunState, visitId: string): boolean {
  return visits.some(({ id, report }) => id === visitId && report !== null);
}

const answerSuccessAbc = (run: string, visit: string) => ({
  run,
  folder: expect.any(String),
  visit,
  iteration: expect.any(Number),
  reportedAt: expect.any(String),
  outcome: "success",
  produced: { digest: "abc" },
});

const SUCCESS_ABC = { outcome: "success", produced: { digest: "abc" } };

afterEach(async () => {
  await closeStarted([]);
  vi.unstubAllEnvs();
});

describe("test.answers on the embedded floor", () => {
  it("answers nothing for node build when the floor run's build visit has not reported", async () => {
    const { client } = await embeddedPage();

    await waitingRun(client);
    client.send({ id: "a1", type: "test.answers", line: "service-line", node: "build" });

    expect(await answerOf(client, "a1")).toEqual([]);
  }, TEST_TIMEOUT_MS);

  it("answers nothing for node done of service-line and for node build of another line when only service-line's build reported", async () => {
    const { client } = await embeddedPage();

    await settledRun(client);
    client.send({ id: "a1", type: "test.answers", line: "service-line", node: "done" });
    const otherNode = await answerOf(client, "a1");

    client.send({ id: "a2", type: "test.answers", line: "other-line", node: "build" });

    expect({ otherNode, otherLine: await answerOf(client, "a2") }).toEqual({ otherNode: [], otherLine: [] });
  }, TEST_TIMEOUT_MS);

  it("lists the build answer success with digest abc when a floor run of service-line reported it", async () => {
    const { client } = await embeddedPage(KEYED_ENUM_DIGEST_COLLECTION);

    const { run, visit, answers } = await reportedBuildAnswers(client, [SUCCESS_ABC]);

    expect(answers).toEqual([answerSuccessAbc(run, visit)]);
  }, TEST_TIMEOUT_MS);

  it("lists only the first answer success when the build visit was reported twice, success then failed", async () => {
    const { client } = await embeddedPage(KEYED_ENUM_DIGEST_COLLECTION);

    const { run, visit, answers } = await reportedBuildAnswers(client, [SUCCESS_ABC, { outcome: "failed", error: "late" }]);

    expect(answers).toEqual([answerSuccessAbc(run, visit)]);
  }, TEST_TIMEOUT_MS);
});
