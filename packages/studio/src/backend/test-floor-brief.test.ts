import { blobHashOf } from "@re-cinq/floor-assembly-lines";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { FloorVisits } from "./test-floor-server.js";
import { createDispatchQueue } from "../test-floor/dispatch-queue.js";
import { answerOf, FLOOR_NOW, briefWith, draftRun, floorHarness, knownVisits, RUN_ID, run, runNeeding, SERVICE_TOKEN as TOKEN, visitsKnowing, visitsOfStoppedRun, WAITING_VISIT_ID, waitingVisit } from "./test-floor.fixtures.js";

const OTHER_VISIT = "223e4567-e89b-42d3-a456-426614174001";
const NEVER_KNOWN_VISIT = "323e4567-e89b-42d3-a456-426614174002";

const ALREADY_DONE_ANSWER = {
  status: 409,
  contentType: "application/problem+json",
  body: { type: "about:blank", title: "Conflict", status: 409, detail: `station run "${WAITING_VISIT_ID}" is already done` },
};

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const INSUFFICIENT_SCOPE_ANSWER = {
  status: 403,
  contentType: "application/problem+json",
  body: { type: "about:blank", title: "Forbidden", status: 403, detail: "Insufficient scope" },
};

function claimableQueue(): { queue: ReturnType<typeof createDispatchQueue>; clock: { advance(millis: number): void } } {
  let now = FLOOR_NOW.getTime();
  const queue = createDispatchQueue(() => new Date(now));

  queue.open(WAITING_VISIT_ID, "station:shout");

  return {
    queue,
    clock: {
      advance: (millis) => {
        now += millis;
      },
    },
  };
}

const postAs = (floor: { url: string }, token: string, route: string, body: object): Promise<Response> =>
  fetch(`${floor.url}${route}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(2000),
  });

const MISSING_DRAFT = "/nonexistent/draft.md";
const visitsWithMissingDraft = visitsKnowing(draftRun, { ...waitingVisit, needs: { draft: MISSING_DRAFT } });

describe("test floor brief route", () => {
  const harness = floorHarness();
  const startedFloor = (visits: FloorVisits = { visitOf: () => undefined }, queue = createDispatchQueue(() => FLOOR_NOW)) => harness.start({ visits, queue });
  const visitTokenOf = async (floor: { url: string }): Promise<string> => ((await (await briefWith(floor, TOKEN)).json()) as { token: string }).token;

  afterEach(async () => {
    await harness.cleanUp();
  });

  it.each([{ id: "not-a-uuid" }, { id: WAITING_VISIT_ID }])("answers 404 no station run to dispatch for GET /station-runs/$id/brief", async ({ id }) => {
    const floor = await startedFloor();
    const response = await briefWith(floor, TOKEN, id);

    expect(await answerOf(response)).toEqual({
      status: 404,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Not Found", status: 404, detail: `no station run "${id}" to dispatch` },
    });
  });

  it("answers 409 when the file of a need is not on disk", async () => {
    const floor = await startedFloor(visitsWithMissingDraft);

    expect(await answerOf(await briefWith(floor, TOKEN))).toEqual({
      status: 409,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Conflict", status: 409, detail: `the file of need draft is not on disk: ${MISSING_DRAFT}` },
    });
  });

  it("answers 500 internal server error for the brief of a visit whose file need draft is a folder", async () => {
    const draftFolder = await harness.tempFolder("test-floor-draft-");
    const floor = await startedFloor(visitsKnowing(draftRun, { ...waitingVisit, needs: { draft: draftFolder } }));

    expect(await answerOf(await briefWith(floor, TOKEN))).toEqual({
      status: 500,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Internal Server Error", status: 500, detail: "An internal server error occurred" },
    });
  });

  it("mints no token for a refused brief, so the next brief carries token 00000000", async () => {
    const draftFolder = await harness.tempFolder("test-floor-draft-");
    const draftPath = join(draftFolder, "draft.md");
    const floor = await startedFloor(visitsKnowing(draftRun, { ...waitingVisit, needs: { draft: draftPath } }));
    const firstResponse = await briefWith(floor, TOKEN);
    await writeFile(draftPath, "text");
    const secondResponse = await briefWith(floor, TOKEN);
    const secondBody = (await secondResponse.json()) as { token: string };

    expect({ first: firstResponse.status, second: secondResponse.status, token: secondBody.token }).toEqual({ first: 409, second: 200, token: "00000000" });
  });

  it("answers 409 when the visit has already reported", async () => {
    const floor = await startedFloor(visitsKnowing(run, { ...waitingVisit, report: { outcome: "success" } }));

    expect(await answerOf(await briefWith(floor, TOKEN))).toEqual(ALREADY_DONE_ANSWER);
  });

  it("answers 409 already done for the brief of waiting visit 123e4567 whose run was stopped", async () => {
    const floor = await startedFloor(visitsOfStoppedRun(run, waitingVisit));

    expect(await answerOf(await briefWith(floor, TOKEN))).toEqual(ALREADY_DONE_ANSWER);
  });

  it("answers 200 with the whole brief of a waiting service visit and the token the floor minted", async () => {
    const floor = await startedFloor(knownVisits);

    expect(await answerOf(await briefWith(floor, TOKEN))).toEqual({
      status: 200,
      contentType: "application/json",
      body: {
        visitId: WAITING_VISIT_ID,
        runId: RUN_ID,
        lineId: "service-line",
        nodeId: "publish",
        iteration: 1,
        floorBaseUrl: floor.url,
        token: "00000000",
        deadlineMinutes: 60,
        settings: null,
        needs: [{ name: "release", kind: "value", value: "v1.2" }],
        produces: [],
        conversation: { mode: "new", save: false },
      },
    });
  });

  it("answers 200 with the brief of its own visit when the bearer is the visit token from the brief", async () => {
    const floor = await startedFloor(knownVisits);
    const first = await briefWith(floor, TOKEN);
    const firstBody = (await first.json()) as { token: string };
    const response = await briefWith(floor, firstBody.token);

    expect({ status: response.status, body: (await response.json()) as unknown }).toEqual({
      status: 200,
      body: { ...firstBody, token: "00000001" },
    });
  });

  it.each([
    { target: "another known visit", visitId: OTHER_VISIT },
    { target: "an unknown visit", visitId: NEVER_KNOWN_VISIT },
  ])("answers 403 when the visit token of one visit asks for the brief of $target", async ({ visitId }) => {
    const floor = await startedFloor(visitsKnowing(run, waitingVisit, { ...waitingVisit, floorVisitId: OTHER_VISIT }));
    const own = (await (await briefWith(floor, TOKEN)).json()) as { token: string };
    const response = await briefWith(floor, own.token, visitId);

    expect(await answerOf(response)).toEqual({
      status: 403,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Forbidden", status: 403, detail: "a visit token may only touch its own visit" },
    });
  });

  it.each([
    { ending: "a report", after: visitsKnowing(run, { ...waitingVisit, report: { outcome: "success" } }) },
    { ending: "its run being stopped", after: visitsOfStoppedRun(run, waitingVisit) },
  ])("answers 409 already done to the own visit token after $ending", async ({ after }) => {
    let isEnded = false;
    const floor = await startedFloor({ visitOf: (floorVisitId) => (isEnded ? after : knownVisits).visitOf(floorVisitId) });
    const own = await visitTokenOf(floor);
    isEnded = true;

    expect(await answerOf(await briefWith(floor, own))).toEqual(ALREADY_DONE_ANSWER);
  });

  it.each([
    {
      refusal: "409 for a file need no longer on disk",
      need: { name: "draft", kind: "file" as const },
      restore: (path: string) => writeFile(path, "text"),
      spoil: (path: string) => rm(path, { force: true, recursive: true }),
      answer: (path: string) => ({ status: 409, title: "Conflict", detail: `the file of need draft is not on disk: ${path}` }),
    },
    {
      refusal: "409 for a git need whose checkout is not a git repository",
      need: { name: "draft", kind: "git" as const },
      restore: (path: string) => mkdir(join(path, ".git"), { recursive: true }),
      spoil: (path: string) => rm(join(path, ".git"), { recursive: true, force: true }),
      answer: (path: string) => ({ status: 409, title: "Conflict", detail: `the checkout of need draft is not a git repository: ${path}` }),
    },
    {
      refusal: "500 for a file need that became a folder",
      need: { name: "draft", kind: "file" as const },
      restore: (path: string) => writeFile(path, "text"),
      spoil: async (path: string) => {
        await rm(path, { force: true });
        await mkdir(path);
      },
      answer: () => ({ status: 500, title: "Internal Server Error", detail: "An internal server error occurred" }),
    },
  ])("answers $refusal to the own visit token and mints no token", async ({ need, restore, spoil, answer }) => {
    const folder = await harness.tempFolder("test-floor-need-");
    const needPath = join(folder, "need");
    await restore(needPath);
    const floor = await startedFloor(visitsKnowing(runNeeding(need), { ...waitingVisit, needs: { draft: needPath } }));
    const own = await visitTokenOf(floor);
    await spoil(needPath);
    const refused = await briefWith(floor, own);
    await rm(needPath, { force: true, recursive: true });
    await restore(needPath);
    const nextBrief = (await (await briefWith(floor, TOKEN)).json()) as { token: string };
    const { status, title, detail } = answer(needPath);

    expect({ refused: await answerOf(refused), nextToken: nextBrief.token }).toEqual({
      refused: { status, contentType: "application/problem+json", body: { type: "about:blank", title, status, detail } },
      nextToken: "00000001",
    });
  });

  it("answers 403 for another visit's brief and mints no token for it and gives it no needs", async () => {
    const draftFolder = await harness.tempFolder("test-floor-drafts-");
    const theirDraft = join(draftFolder, "theirs.md");
    await writeFile(theirDraft, "THEIRS");
    const { tokens } = await harness.optionsWith();
    const otherToken = tokens.mint(OTHER_VISIT);
    const floor = await harness.start({
      tokens,
      visits: visitsKnowing(draftRun, { ...waitingVisit, needs: { draft: theirDraft } }, { ...waitingVisit, floorVisitId: OTHER_VISIT, needs: { draft: theirDraft } }),
    });
    const own = (await (await briefWith(floor, TOKEN)).json()) as { token: string };
    const refused = await briefWith(floor, own.token, OTHER_VISIT);
    const otherBlob = await fetch(`${floor.url}/blobs/${blobHashOf(Buffer.from("THEIRS"))}`, { headers: { authorization: `Bearer ${otherToken}` }, signal: AbortSignal.timeout(2000) });
    const nextBrief = (await (await briefWith(floor, TOKEN, OTHER_VISIT)).json()) as { token: string };

    expect({ refused: await answerOf(refused), otherBlobStatus: otherBlob.status, nextToken: nextBrief.token }).toEqual({
      refused: {
        status: 403,
        contentType: "application/problem+json",
        body: { type: "about:blank", title: "Forbidden", status: 403, detail: "a visit token may only touch its own visit" },
      },
      otherBlobStatus: 404,
      nextToken: "00000002",
    });
  });

  it("answers 403 Insufficient scope to the visit token on POST /events/claim and leaves the dispatch for the next service claim", async () => {
    const queue = createDispatchQueue(() => FLOOR_NOW);
    queue.open(WAITING_VISIT_ID, "station:shout");
    const floor = await startedFloor(knownVisits, queue);
    const refused = await postAs(floor, await visitTokenOf(floor), "/events/claim", { tags: ["station:shout"], limit: 1 });
    const nextClaim = await postAs(floor, TOKEN, "/events/claim", { tags: ["station:shout"], limit: 1 });

    expect({ refused: await answerOf(refused), nextClaim: await answerOf(nextClaim) }).toEqual({
      refused: INSUFFICIENT_SCOPE_ANSWER,
      nextClaim: {
        status: 200,
        contentType: "application/json",
        body: [{ id: expect.any(String) as unknown, name: "station_run.dispatch", tags: ["station:shout"], attempts: 0, payload: { visitId: WAITING_VISIT_ID } }],
      },
    });
  });

  it("answers 403 Insufficient scope to the visit token on POST /events/{id}/ack and leaves the claimed dispatch unacked", async () => {
    const { queue, clock } = claimableQueue();
    const [{ id }] = queue.claim(["station:shout"], 1);
    const floor = await startedFloor(knownVisits, queue);
    const refused = await postAs(floor, await visitTokenOf(floor), `/events/${id}/ack`, {});
    queue.fail(id, { permanent: false, error: "boom" });
    clock.advance(ONE_DAY_MS);

    expect({ refused: await answerOf(refused), reclaimed: queue.claim(["station:shout"], 1).map((event) => event.attempts) }).toEqual({
      refused: INSUFFICIENT_SCOPE_ANSWER,
      reclaimed: [1],
    });
  });

  it("answers 403 Insufficient scope to the visit token on POST /events/{id}/fail and leaves the dispatch claimed", async () => {
    const { queue, clock } = claimableQueue();
    const [{ id }] = queue.claim(["station:shout"], 1);
    const floor = await startedFloor(knownVisits, queue);
    const refused = await postAs(floor, await visitTokenOf(floor), `/events/${id}/fail`, { error: "boom", permanent: false });
    clock.advance(ONE_DAY_MS);

    expect({ refused: await answerOf(refused), reclaimed: queue.claim(["station:shout"], 1) }).toEqual({
      refused: INSUFFICIENT_SCOPE_ANSWER,
      reclaimed: [],
    });
  });
});
