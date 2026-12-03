import { definitionHash } from "@re-cinq/floor-assembly-lines";
import { readdir, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readTestLine } from "../backend/read-test-line.js";
import { GREET_COLLECTION } from "../backend/test-run.fixtures.js";
import type { TestRunListing } from "../test-run/test-run-state.js";
import { resultOf, running, WAIT_MS, waitingServiceVisit } from "./studio-command.fixtures.js";

afterEach(async () => {
  await Promise.all(running.splice(0).map((studio) => studio.close()));
});

const greetVisitWithToken = async () => {
  const waiting = await waitingServiceVisit(GREET_COLLECTION);
  const { floorUrl, floorToken, visitId } = waiting;
  const brief = await fetch(`${floorUrl}/station-runs/${visitId}/brief`, { headers: { authorization: `Bearer ${floorToken}` }, signal: AbortSignal.timeout(WAIT_MS) });

  return { ...waiting, token: ((await brief.json()) as { token: string }).token };
};

const postStart = (floorUrl: string | undefined, token: string, lineId: string, startItems: Record<string, unknown>): Promise<Response> =>
  fetch(`${floorUrl}/assembly-lines/${lineId}/start`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ startItems }),
    signal: AbortSignal.timeout(WAIT_MS),
  });

const claimGreeter = (floorUrl: string | undefined, floorToken: string): Promise<Response> =>
  fetch(`${floorUrl}/events/claim`, {
    method: "POST",
    headers: { authorization: `Bearer ${floorToken}`, "content-type": "application/json" },
    body: JSON.stringify({ tags: ["station:greeter"], limit: 10 }),
    signal: AbortSignal.timeout(WAIT_MS),
  });

describe("studioCommand over the test floor's POST /assembly-lines/{id}/start", () => {
  it("answers 201 with the new run of greet, not joined, when a worker starts it with name Ada", async () => {
    const { client, floorUrl, collectionDir, token } = await greetVisitWithToken();

    const started = await postStart(floorUrl, token, "greet", { name: { kind: "value", ref: "Ada", by: "worker" } });
    const body: unknown = await started.json().catch(() => undefined);
    client.send({ id: "list", type: "test.list" });
    const listed = ((await resultOf(client, "list")) as TestRunListing[]).find((listing) => listing.line === "greet");

    expect({ status: started.status, body }).toEqual({
      status: 201,
      body: {
        joined: false,
        run: {
          id: listed?.run,
          lineId: "greet",
          lineHash: definitionHash((await readTestLine(collectionDir, "greet")).body),
          repo: null,
          subjectKey: null,
          startItems: { name: { kind: "value", ref: "Ada", by: "start" } },
          outcome: null,
          reason: null,
          createdAt: listed?.startedAt,
          finishedAt: null,
        },
      },
    });
  });

  it.each([
    { case: "a line the collection does not have", lineId: "nowhere", startItems: {}, detail: "the collection has no line nowhere" },
    { case: "greet without its required name", lineId: "greet", startItems: {}, detail: "greet cannot start: name is missing" },
    { case: "greet with a blank name", lineId: "greet", startItems: { name: { kind: "value", ref: "  ", by: "worker" } }, detail: "greet cannot start: name is missing" },
  ])("answers 400 and writes no run folder when a worker starts $case", async ({ lineId, startItems, detail }) => {
    const { client, floorUrl, token } = await greetVisitWithToken();
    client.send({ id: "list", type: "test.list" });
    const [{ folder }] = (await resultOf(client, "list")) as TestRunListing[];

    const refused = await postStart(floorUrl, token, lineId, startItems);
    const answer = { status: refused.status, body: await refused.json().catch(() => undefined), workspaceEntries: await readdir(dirname(folder)) };

    expect(answer).toEqual({
      status: 400,
      body: { type: "about:blank", status: 400, title: "Bad Request", detail },
      workspaceEntries: [basename(folder)],
    });
  });

  it("starts greet from the starting run's copy after greet is deleted from the collection", async () => {
    const { floorUrl, collectionDir, token } = await greetVisitWithToken();
    await rm(join(collectionDir, "greet"), { recursive: true });

    const started = await postStart(floorUrl, token, "greet", { name: { kind: "value", ref: "Ada", by: "worker" } });
    const body = (await started.json().catch(() => ({}))) as { run?: { lineId?: string } };

    expect({ status: started.status, lineId: body.run?.lineId }).toEqual({ status: 201, lineId: "greet" });
  });

  it("dispatches the started greet run's greeter visit to a worker claiming station:greeter", async () => {
    const { floorUrl, floorToken, token } = await greetVisitWithToken();
    await postStart(floorUrl, token, "greet", { name: { kind: "value", ref: "Ada", by: "worker" } });

    const claimed = (await (await claimGreeter(floorUrl, floorToken)).json()) as { name: string; tags: string[] }[];

    expect(claimed.map(({ name, tags }) => ({ name, tags }))).toEqual([{ name: "station_run.dispatch", tags: ["station:greeter"] }]);
  });
});
