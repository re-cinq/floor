import { readdir } from "node:fs/promises";
import { Refusal } from "@re-cinq/floor-assembly-lines";
import { claimEventsSchema, failEventSchema } from "@re-cinq/floor-pipeline/wire-schemas";
import { afterEach, describe, expect, it } from "vitest";
import type { ZodType } from "zod";
import { createBlobStore } from "../test-floor/blob-store.js";
import { createDispatchQueue } from "../test-floor/dispatch-queue.js";
import { startTestFloor } from "./test-floor-server.js";
import { BEARER, claimedOf, claimResponseOf, FLOOR_NOW as NOW, failResponseOf, floorHarness, SERVICE_TOKEN, SHOUT_CLAIM } from "./test-floor.fixtures.js";

const PROBLEM_TYPE = "application/problem+json";
const NEEDS_TOKEN = {
  status: 401,
  contentType: PROBLEM_TYPE,
  body: { type: "about:blank", title: "Unauthorized", status: 401, detail: "missing or invalid bearer token" },
};
const NOT_SERVED = {
  status: 404,
  contentType: PROBLEM_TYPE,
  body: {
    type: "about:blank",
    title: "Not Found",
    status: 404,
    detail:
      "the Studio test floor serves only what a station uses: POST /events/claim, POST /events/{id}/ack, POST /events/{id}/fail, POST /events, GET /station-runs/{visit}/brief, POST /station-runs/{visit}/records, GET /blobs/{hash}, POST /blobs, POST /assembly-lines/{id}/start",
  },
};

async function answerOf(url: string, init: RequestInit = {}): Promise<{ status: number; contentType: string | null; body: unknown }> {
  return problemOf(await fetch(url, { ...init, signal: AbortSignal.timeout(5000) }));
}

function errorsOf(schema: ZodType, body: unknown): string[] {
  const parsed = schema.safeParse(body);
  const issues = parsed.success ? [] : parsed.error.issues;

  return issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
}

function ackResponseOf(url: string, id: string): Promise<Response> {
  return fetch(`${url}/events/${id}/ack`, { method: "POST", headers: BEARER, signal: AbortSignal.timeout(2000) });
}

async function problemOf(response: Response): Promise<{ status: number; contentType: string | null; body: unknown }> {
  return { status: response.status, contentType: response.headers.get("content-type"), body: (await response.json()) as unknown };
}

function movableClock(start: Date): { now(): Date; advance(millis: number): void } {
  let current = start;

  return {
    now: () => current,
    advance: (millis) => {
      current = new Date(current.getTime() + millis);
    },
  };
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const PROBLEM = { type: "about:blank", title: "Bad Request", status: 400 };

describe("test floor server", () => {
  const harness = floorHarness();
  const startedFloor = (port = 0, queue = createDispatchQueue(() => NOW)) => harness.start({ port, queue });

  async function claimedFirstVisit() {
    const clock = movableClock(NOW);
    const queue = createDispatchQueue(clock.now);
    queue.open("visit-1", "station:shout");
    const floor = await startedFloor(0, queue);
    const [{ id }] = await claimedOf(floor.url);

    return { clock, queue, floor, id };
  }

  afterEach(async () => {
    await harness.cleanUp();
  });

  it.each([
    { method: "POST", path: "/events/claim", body: JSON.stringify({ tags: ["station:shout"], limit: 1 }) },
    { method: "GET", path: "/blobs/sha256-abc", body: undefined },
  ])("answers 401 to $method $path with no authorization header", async ({ method, path, body }) => {
    const floor = await startedFloor();

    expect(await answerOf(`${floor.url}${path}`, { method, body })).toEqual(NEEDS_TOKEN);
  });

  it.each([
    { label: "another scheme", authorization: "Basic floor-token" },
    { label: "a scheme as long as Bearer", authorization: "Bearxx floor-token" },
    { label: "a wrong token", authorization: "Bearer wrong-token" },
    { label: "an empty token", authorization: "Bearer " },
    { label: "the bare token", authorization: "floor-token" },
    { label: "a lowercase scheme", authorization: "bearer floor-token" },
    { label: "two spaces after the scheme", authorization: "Bearer  floor-token" },
    { label: "a token of another length", authorization: "Bearer x" },
  ])("answers 401 to GET /assembly-runs when the authorization header is $label", async ({ authorization }) => {
    const floor = await startedFloor();

    expect(await answerOf(`${floor.url}/assembly-runs`, { headers: { authorization } })).toEqual(NEEDS_TOKEN);
  });

  it.each([
    { label: "limit 0", payload: JSON.stringify({ tags: ["station:shout"], limit: 0 }), problem: { detail: "invalid claim request", errors: errorsOf(claimEventsSchema, { tags: ["station:shout"], limit: 0 }) } },
    { label: "limit -1", payload: JSON.stringify({ tags: ["station:shout"], limit: -1 }), problem: { detail: "invalid claim request", errors: errorsOf(claimEventsSchema, { tags: ["station:shout"], limit: -1 }) } },
    { label: "limit 1.5", payload: JSON.stringify({ tags: ["station:shout"], limit: 1.5 }), problem: { detail: "invalid claim request", errors: errorsOf(claimEventsSchema, { tags: ["station:shout"], limit: 1.5 }) } },
    { label: "limit missing", payload: JSON.stringify({ tags: ["station:shout"] }), problem: { detail: "invalid claim request", errors: errorsOf(claimEventsSchema, { tags: ["station:shout"] }) } },
    { label: "tags missing", payload: JSON.stringify({ limit: 1 }), problem: { detail: "invalid claim request", errors: errorsOf(claimEventsSchema, { limit: 1 }) } },
    { label: "tags that are not an array", payload: JSON.stringify({ tags: "station:shout", limit: 1 }), problem: { detail: "invalid claim request", errors: errorsOf(claimEventsSchema, { tags: "station:shout", limit: 1 }) } },
    { label: "a body of JSON null", payload: "null", problem: { detail: "invalid claim request", errors: errorsOf(claimEventsSchema, null) } },
    { label: "an empty body", payload: "", problem: { detail: "invalid claim request", errors: errorsOf(claimEventsSchema, undefined) } },
    { label: "a body that is not JSON", payload: "not json", problem: { detail: "Invalid request payload JSON format" } },
  ])("answers 400 invalid claim request to POST /events/claim with $label", async ({ payload, problem }) => {
    const floor = await startedFloor();
    const response = await claimResponseOf(floor.url, payload);

    expect(await problemOf(response)).toEqual({
      status: 400,
      contentType: "application/problem+json",
      body: { ...PROBLEM, ...problem },
    });
  });

  it("answers 204 with no body to a claim of station:shout when nothing is queued", async () => {
    const floor = await startedFloor();
    const response = await claimResponseOf(floor.url, SHOUT_CLAIM);

    expect({ status: response.status, body: await response.text() }).toEqual({ status: 204, body: "" });
  });

  it("answers 204 to a claim on /events/claim?trace=1, ignoring the query as the floor does", async () => {
    const floor = await startedFloor();
    const response = await claimResponseOf(floor.url, SHOUT_CLAIM, "?trace=1");

    expect({ status: response.status, body: await response.text() }).toEqual({ status: 204, body: "" });
  });

  it("answers 200 with the queued dispatch to a claim of station:shout", async () => {
    const queue = createDispatchQueue(() => NOW);
    queue.open("visit-1", "station:shout");
    const floor = await startedFloor(0, queue);
    const response = await claimResponseOf(floor.url, SHOUT_CLAIM);

    expect({ status: response.status, body: (await response.json()) as unknown }).toEqual({
      status: 200,
      body: [{ id: expect.any(String) as unknown, name: "station_run.dispatch", tags: ["station:shout"], attempts: 0, payload: { visitId: "visit-1" } }],
    });
  });

  it.each<{ label: string; headers: Record<string, string>; claimedBy: string }>([
    { label: "x-worker-id worker-7", headers: { "x-worker-id": "worker-7" }, claimedBy: "worker-7" },
    { label: "no x-worker-id header", headers: {}, claimedBy: "127.0.0.1" },
    { label: "an empty x-worker-id header", headers: { "x-worker-id": "" }, claimedBy: "" },
  ])("records claimedBy $claimedBy on a claim with $label", async ({ headers, claimedBy }) => {
    const queue = createDispatchQueue(() => NOW);
    queue.open("visit-1", "station:shout");
    const floor = await startedFloor(0, queue);
    await fetch(`${floor.url}/events/claim`, {
      method: "POST",
      headers: { ...BEARER, ...headers, "content-type": "application/json" },
      body: SHOUT_CLAIM,
      signal: AbortSignal.timeout(5000),
    });

    expect(queue.dispatchOf("visit-1")).toMatchObject({ tag: "station:shout", claimedBy });
  });

  it.each([
    { label: "the claimed dispatch", ackedId: (claimedId: string) => claimedId },
    { label: "an id the queue never gave", ackedId: () => "no-such-event" },
  ])("answers 204 to POST /events/{id}/ack for $label and the next claim answers 204", async ({ ackedId }) => {
    const { floor, id } = await claimedFirstVisit();
    const ack = await ackResponseOf(floor.url, ackedId(id));
    const nextClaim = await claimResponseOf(floor.url, SHOUT_CLAIM);

    expect({ ack: ack.status, nextClaim: nextClaim.status }).toEqual({ ack: 204, nextClaim: 204 });
  });

  it("never hands out again a dispatch acked over HTTP, even after it fails and its backoff passes", async () => {
    const { clock, queue, floor, id } = await claimedFirstVisit();
    await ackResponseOf(floor.url, id);
    queue.fail(id, { permanent: false, error: "boom" });
    clock.advance(ONE_DAY_MS);

    expect((await claimResponseOf(floor.url, SHOUT_CLAIM)).status).toBe(204);
  });

  it.each([
    { label: "permanent missing", payload: JSON.stringify({ error: "boom" }), problem: { detail: "invalid fail request", errors: errorsOf(failEventSchema, { error: "boom" }) } },
    { label: "error missing", payload: JSON.stringify({ permanent: false }), problem: { detail: "invalid fail request", errors: errorsOf(failEventSchema, { permanent: false }) } },
    { label: "permanent that is not a boolean", payload: JSON.stringify({ error: "boom", permanent: "yes" }), problem: { detail: "invalid fail request", errors: errorsOf(failEventSchema, { error: "boom", permanent: "yes" }) } },
    { label: "an empty body", payload: "", problem: { detail: "invalid fail request", errors: errorsOf(failEventSchema, undefined) } },
    { label: "a body that is not JSON", payload: "not json", problem: { detail: "Invalid request payload JSON format" } },
  ])("answers 400 invalid fail request to POST /events/{id}/fail with $label", async ({ payload, problem }) => {
    const floor = await startedFloor();
    const response = await failResponseOf(floor.url, "event-1", payload);

    expect(await problemOf(response)).toEqual({
      status: 400,
      contentType: "application/problem+json",
      body: { ...PROBLEM, ...problem },
    });
  });

  it("answers 204 to a fail of an id the queue never gave and leaves the dispatch to the next claim", async () => {
    const queue = createDispatchQueue(() => NOW);
    queue.open("visit-1", "station:shout");
    const floor = await startedFloor(0, queue);
    const fail = await failResponseOf(floor.url, "no-such-event", JSON.stringify({ error: "boom", permanent: true }));
    const nextClaim = await claimResponseOf(floor.url, SHOUT_CLAIM);

    expect({ fail: fail.status, nextClaim: nextClaim.status }).toEqual({ fail: 204, nextClaim: 200 });
  });

  it("answers 204 to a fail and hands the dispatch out again with attempts 1 once its backoff passes", async () => {
    const { clock, floor, id } = await claimedFirstVisit();
    const fail = await failResponseOf(floor.url, id, JSON.stringify({ error: "boom", permanent: false }));
    clock.advance(ONE_DAY_MS);
    const claimed = await claimedOf(floor.url);

    expect({ fail: fail.status, claimed }).toEqual({
      fail: 204,
      claimed: [{ id, name: "station_run.dispatch", tags: ["station:shout"], attempts: 1, payload: { visitId: "visit-1" } }],
    });
  });

  it("answers 400 Invalid request url to an ack whose id is not a valid escape", async () => {
    const floor = await startedFloor();
    const response = await ackResponseOf(floor.url, "%E0%A4%A");

    expect(await problemOf(response)).toEqual({
      status: 400,
      contentType: "application/problem+json",
      body: { type: "about:blank", title: "Bad Request", status: 400, detail: "Invalid request url" },
    });
  });

  it("answers 404 naming the served routes to GET /assembly-runs with the service token", async () => {
    const floor = await startedFloor();

    expect(await answerOf(`${floor.url}/assembly-runs`, { headers: { authorization: `Bearer ${SERVICE_TOKEN}` } })).toEqual(NOT_SERVED);
  });

  it("answers the 404 problem naming the served routes to GET /assembly-runs with a visit token", async () => {
    const { tokens } = await harness.optionsWith();
    const floor = await harness.start({ tokens });

    expect(await answerOf(`${floor.url}/assembly-runs`, { headers: { authorization: `Bearer ${tokens.mint("visit-1")}` } })).toEqual(NOT_SERVED);
  });

  it.each(
    [
      { route: "POST /events/event-1/ack", body: undefined },
      { route: "POST /events/event-1/fail", body: JSON.stringify({ error: "boom", permanent: false }) },
      { route: "GET /station-runs/visit-1/brief", body: undefined },
      { route: "POST /blobs", body: "HELLO FLOOR" },
    ].flatMap((request) => [
      { ...request, caller: "an unknown token", authorization: "Bearer unknown-token" },
      { ...request, caller: "the service token behind another scheme", authorization: `Basic  ${SERVICE_TOKEN}` },
    ]),
  )("answers 401 to $route from $caller", async ({ route, body, authorization }) => {
    const [method, path] = route.split(" ");
    const blobFolder = await harness.tempFolder("test-floor-unauthorized-");
    const floor = await harness.start({ blobs: createBlobStore(blobFolder) });
    const answer = await answerOf(`${floor.url}${path}`, { method, body, headers: { authorization } });

    expect({ ...answer, stored: await readdir(blobFolder) }).toEqual({ ...NEEDS_TOKEN, stored: [] });
  });

  it.each([
    { method: "GET", path: "/events/claim" },
    { method: "POST", path: "/events" },
  ])("answers the 404 problem to $method $path", async ({ method, path }) => {
    const floor = await startedFloor();

    expect(await answerOf(`${floor.url}${path}`, { method, headers: BEARER })).toEqual(NOT_SERVED);
  });

  it("rejects when another server already holds its port", async () => {
    const { port } = new URL((await startedFloor()).url);

    await expect(startedFloor(Number(port))).rejects.toThrow(new Error(`the test floor cannot listen on 127.0.0.1:${port}: the port is in use`));
  });

  it("rejects with ERR_SOCKET_BAD_PORT when asked for port 70000", async () => {
    await expect(startedFloor(70000)).rejects.toMatchObject({ code: "ERR_SOCKET_BAD_PORT" });
  });

  it("answers on 127.0.0.1", async () => {
    const { hostname, port } = new URL((await startedFloor()).url);

    expect({ hostname, hasPort: Number(port) > 0 }).toEqual({ hostname: "127.0.0.1", hasPort: true });
  });

  it("refuses to start with an empty service token", async () => {
    await expect(startTestFloor(await harness.optionsWith({ token: "" }))).rejects.toThrow(new Refusal("the test floor needs a service token to start"));
  });
});
