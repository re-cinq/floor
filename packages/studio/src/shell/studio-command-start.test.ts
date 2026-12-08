import { enforce } from "@re-cinq/floor-assembly-lines";
import { afterEach, describe, expect, it, vi } from "vitest";
import { call } from "../backend/embedded-floor.fixtures.js";
import { closeStarted } from "./studio-command.fixtures.js";
import { answerOf, embeddedPage, emptyWorkspace, KEYED_GREET_COLLECTION, waitingRun, workerOf } from "./studio-command-floor-test-start.fixtures.js";

const TEST_TIMEOUT_MS = 15000;
const ADA = { name: { kind: "value", ref: "Ada", by: "worker" } };

afterEach(async () => {
  await closeStarted([]);
  vi.unstubAllEnvs();
});

async function greetVisitWithToken() {
  const page = await embeddedPage(KEYED_GREET_COLLECTION);
  const { visit } = await waitingRun(page.client);

  await publishedGreet(page.client);
  const briefed = await workerOf(page).stationRuns.brief(visit);

  return { ...page, token: briefed.kind === "brief" ? briefed.brief.token : "no brief" };
}

async function publishedGreet(client: Parameters<typeof answerOf>[0]): Promise<void> {
  client.send({ id: "first-greet", type: "test.start", line: "greet", workspace: emptyWorkspace(), entered: { name: "Bob" }, permission: "acceptEdits" });
  await answerOf(client, "first-greet");
}

const postStart = ({ floor }: { floor: { url: string } }, token: string, lineId: string, startItems: Record<string, unknown>): Promise<Response> =>
  call(floor, `/assembly-lines/${lineId}/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ startItems }) }, token);

describe("a worker's POST /assembly-lines/{id}/start on the embedded floor it printed", () => {
  it("answers 201 with the new run of greet, not joined, when a worker starts it with name Ada", async () => {
    const page = await greetVisitWithToken();

    const started = await postStart(page, page.token, "greet", ADA);

    expect({ status: started.status, body: await started.json() }).toMatchObject({ status: 201, body: { joined: false, run: { lineId: "greet", startItems: { name: { kind: "value", ref: "Ada" } } } } });
  }, TEST_TIMEOUT_MS);

  it.each([
    { case: "a line the floor does not have", lineId: "nowhere", startItems: {} },
    { case: "greet without its required name", lineId: "greet", startItems: {} },
  ])("answers 400 when a worker starts $case", async ({ lineId, startItems }) => {
    const page = await greetVisitWithToken();

    expect((await postStart(page, page.token, lineId, startItems)).status).toEqual(400);
  }, TEST_TIMEOUT_MS);

  it("dispatches the started greet run's greeter visit to a worker claiming station:greeter", async () => {
    const page = await greetVisitWithToken();

    const { run } = (await (await postStart(page, page.token, "greet", ADA)).json()) as { run: { id: string } };
    const worker = workerOf(page);
    const [{ id: greeterVisit }] = await vi.waitFor(async () => {
      const visits = await worker.stationRuns.list({ run: run.id });

      enforce(visits.length === 1, "the started greet run has no visit yet");

      return visits;
    });
    const claimed = await worker.events.claim({ tags: ["station:greeter"], limit: 10 });

    expect(claimed.filter(({ payload }) => (payload as { visitId?: string }).visitId === greeterVisit).map(({ name, tags }) => ({ name, tags }))).toEqual([{ name: "station_run.dispatch", tags: ["station:greeter"] }]);
  }, TEST_TIMEOUT_MS);
});
