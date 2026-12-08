import { afterEach, describe, expect, it, vi } from "vitest";
import { closeStarted } from "./studio-command.fixtures.js";
import { answerOf, embeddedPage, postReport, reportOutcomeOf, reportsHandled, stateWithStatusOf, waitingRun } from "./studio-command-floor-test-start.fixtures.js";

const TEST_TIMEOUT_MS = 15000;

afterEach(async () => {
  await closeStarted([]);
  vi.unstubAllEnvs();
});

describe("a worker's POST /events on the embedded floor it printed", () => {
  it("answers 201 and settles the run on the builder's success report", async () => {
    const page = await embeddedPage();
    const { run, visit } = await waitingRun(page.client);

    const reported = await postReport(page, visit, { outcome: "success" });

    expect({ status: reported.status, settled: await stateWithStatusOf(page.client, "settled", run), outcome: await reportOutcomeOf(page, visit) }).toMatchObject({
      status: 201,
      settled: { status: "settled", ending: { outcome: "finished" } },
      outcome: "success",
    });
  }, TEST_TIMEOUT_MS);

  it("answers 400 and keeps the visit open when the worker reports the outcome approved, which station builder does not declare", async () => {
    const page = await embeddedPage();
    const { visit } = await waitingRun(page.client);

    const refused = await postReport(page, visit, { outcome: "approved" });

    expect({ status: refused.status, outcome: await reportOutcomeOf(page, visit) }).toEqual({ status: 400, outcome: undefined });
  }, TEST_TIMEOUT_MS);

  it.each([
    { late: "a person's success answer, then the worker's failed", personFirst: true, outcome: "failed" },
    { late: "the worker's success posted twice", personFirst: false, outcome: "success" },
  ])("answers 201 and keeps build success for $late", async ({ personFirst, outcome }) => {
    const page = await embeddedPage();
    const { run, visit } = await waitingRun(page.client);

    if (personFirst) page.client.send({ id: "person", type: "test.report", run, visit, outcome: "success", produced: {} });
    if (personFirst) await answerOf(page.client, "person");
    if (!personFirst) await postReport(page, visit, { outcome: "success" });
    await reportsHandled(page, run, 1);

    const late = await postReport(page, visit, { outcome });

    await stateWithStatusOf(page.client, "settled", run);
    expect({ status: late.status, outcome: await reportOutcomeOf(page, visit) }).toEqual({ status: 201, outcome: "success" });
  }, TEST_TIMEOUT_MS);

  it("answers 201 and keeps the run cancelled when the worker reports success into a cancelled run", async () => {
    const page = await embeddedPage();
    const { run, visit } = await waitingRun(page.client);

    page.client.send({ id: "cancel", type: "test.cancel", run });
    await answerOf(page.client, "cancel");
    const late = await postReport(page, visit, { outcome: "success" });
    await reportsHandled(page, run, 1);
    page.client.send({ id: "read-run", type: "test.read", run });

    expect({ status: late.status, run: await answerOf(page.client, "read-run") }).toMatchObject({ status: 201, run: { status: "settled", ending: { outcome: "cancelled" } } });
  }, TEST_TIMEOUT_MS);
});
