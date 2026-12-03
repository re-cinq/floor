import { blobHashOf } from "@re-cinq/floor-assembly-lines";
import { createFloorClient, createVisitClient, serviceToken, visitToken } from "@re-cinq/floor-client";
import type { FileNeed, VisitBrief } from "@re-cinq/floor-contracts";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDispatchQueue } from "../test-floor/dispatch-queue.js";
import type { FloorVisits, TestFloor } from "./test-floor-server.js";
import { FLOOR_NOW, floorHarness, run, runNeeding, SERVICE_TOKEN, visitsKnowing, WAITING_VISIT_ID, waitingVisit } from "./test-floor.fixtures.js";

const SHOUT_CLAIM = { tags: ["station:shout"], limit: 10 };
const OTHER_VISIT = "223e4567-e89b-42d3-a456-426614174001";
const draftRun = runNeeding({ name: "draft", kind: "file" });

describe("the floor client against Studio's test floor", () => {
  const harness = floorHarness();

  async function clientWith(token: string, visitIds: string[] = ["visit-1"]) {
    const queue = createDispatchQueue(() => FLOOR_NOW);
    visitIds.forEach((visitId) => queue.open(visitId, "station:shout"));
    const floor = await harness.start({ queue });

    return createFloorClient({ url: floor.url, token: serviceToken(token) });
  }

  afterEach(async () => {
    await harness.cleanUp();
  });

  it("claims the station:shout dispatch the queue holds", async () => {
    const client = await clientWith(SERVICE_TOKEN);

    expect(await client.events.claim(SHOUT_CLAIM)).toEqual([
      { id: expect.any(String), name: "station_run.dispatch", tags: ["station:shout"], attempts: 0, payload: { visitId: "visit-1" } },
    ]);
  });

  it("acks and fails without a refusal", async () => {
    const client = await clientWith(SERVICE_TOKEN, ["visit-1", "visit-2"]);
    const [first, second] = await client.events.claim(SHOUT_CLAIM);

    expect(await Promise.all([client.events.ack(first.id), client.events.fail(second.id, "boom")])).toEqual([undefined, undefined]);
  });

  it("reads the test floor's refusal of a wrong token as a FloorProblem with its detail", async () => {
    const client = await clientWith("wrong-token");

    await expect(client.events.claim(SHOUT_CLAIM)).rejects.toMatchObject({
      status: 401,
      title: "Unauthorized",
      detail: "missing or invalid bearer token",
    });
  });

  const floorKnowing = (visits: FloorVisits) => harness.start({ visits });

  const clientOf = (floor: TestFloor, token: string = SERVICE_TOKEN) => createFloorClient({ url: floor.url, token: serviceToken(token) });

  const briefOf = async (floor: TestFloor, visitId: string): Promise<VisitBrief> => {
    const outcome = await clientOf(floor).stationRuns.brief(visitId);

    return (outcome as Extract<typeof outcome, { kind: "brief" }>).brief;
  };

  it("reads the brief of a visit the floor does not know as absent", async () => {
    const floor = await floorKnowing({ visitOf: () => undefined });

    expect(await clientOf(floor).stationRuns.brief(WAITING_VISIT_ID)).toEqual({ kind: "absent" });
  });

  it("reads the brief of a visit that has reported as reported", async () => {
    const floor = await floorKnowing(visitsKnowing(run, { ...waitingVisit, report: { outcome: "success" } }));

    expect(await clientOf(floor).stationRuns.brief(WAITING_VISIT_ID)).toEqual({ kind: "reported" });
  });

  it("reads the refusal of a wrong token on a brief as a FloorProblem with its detail", async () => {
    const floor = await floorKnowing(visitsKnowing(run, waitingVisit));

    await expect(clientOf(floor, "wrong-token").stationRuns.brief(WAITING_VISIT_ID)).rejects.toMatchObject({
      status: 401,
      title: "Unauthorized",
      detail: "missing or invalid bearer token",
    });
  });

  it("reads the refusal of visit A's token on the brief of visit B as a FloorProblem with its detail", async () => {
    const floor = await floorKnowing(visitsKnowing(run, waitingVisit, { ...waitingVisit, floorVisitId: OTHER_VISIT }));
    const visitAClient = clientOf(floor, (await briefOf(floor, WAITING_VISIT_ID)).token);

    await expect(visitAClient.stationRuns.brief(OTHER_VISIT)).rejects.toMatchObject({
      status: 403,
      title: "Forbidden",
      detail: "a visit token may only touch its own visit",
    });
  });

  it("reads the bytes of a file need and stores new bytes as {hash, size} with the visit token from the brief", async () => {
    const draftPath = join(await harness.tempFolder("test-floor-draft-"), "draft.md");
    await writeFile(draftPath, "DRAFT");
    const floor = await floorKnowing(visitsKnowing(draftRun, { ...waitingVisit, needs: { draft: draftPath } }));
    const brief = await briefOf(floor, WAITING_VISIT_ID);
    const [draftNeed] = brief.needs as FileNeed[];
    const visit = createVisitClient({ url: floor.url, token: visitToken(brief.token), visitId: WAITING_VISIT_ID });
    const needBytes = Buffer.from((await visit.readBlob(draftNeed.url))!.bytes).toString();
    const stored = await visit.storeBlob(Buffer.from("NEW"));

    expect({ needBytes, stored }).toEqual({ needBytes: "DRAFT", stored: { hash: blobHashOf(Buffer.from("NEW")), size: 3 } });
  });
});
