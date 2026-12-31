import { describe, expect, it } from "vitest";
import { mintVisitToken } from "../visit-token.js";
import { postReport, type PostedReport } from "../report-fixtures.js";
import { VISIT_TOKEN_SECRET, authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, deps, pool } = setupTestServer();
const FUTURE_DEADLINE = new Date("2026-01-01T01:00:00Z");

async function enqueueDispatch(tags: string[]): Promise<string> {
  const response = await injectJson<{ id: string }>(server(), {
    method: "POST",
    url: "/events",
    headers: authHeaders(),
    payload: { name: "station_run.dispatch", payload: { visitId: "v1" }, tags },
  });

  return response.result.id;
}

async function openPublisherVisit(nodeId: string): Promise<string> {
  await deps().definitions.put("line", "line", { entry: "publish", exit: "done", args: {}, nodes: [{ id: "publish", station: "publisher" }, { id: "done" }], edges: [] });
  await deps().definitions.put("station", "publisher", { kind: "human", outcomes: ["success", "failure"], needs: [], produces: [] });
  const { run } = await deps().runs.start({ lineId: "line", repo: "r", startItems: {} });
  const { visit } = await deps().runs.openVisit(run.id, nodeId, 1);

  return visit.id;
}

describe("POST /events", () => {
  it("enqueues and returns 201", async () => {
    const response = await injectJson(server(), { method: "POST", url: "/events", headers: authHeaders(), payload: { name: "manual.tick", payload: {} } });

    expect(response.statusCode).toBe(201);
  });

  it("refuses a schedule's tick with 403, since only the schedule posts one", async () => {
    const response = await injectJson(server(), { method: "POST", url: "/events", headers: authHeaders(), payload: { name: "schedule.nightly.tick", payload: {} } });

    expect(response.statusCode).toBe(403);
  });

  it("enqueues nothing for a refused schedule's tick", async () => {
    await injectJson(server(), { method: "POST", url: "/events", headers: authHeaders(), payload: { name: "schedule.nightly.tick", payload: {} } });

    const response = await injectJson<{ items: unknown[] }>(server(), { method: "GET", url: "/events?name=schedule.nightly.tick", headers: authHeaders() });

    expect(response.result.items).toEqual([]);
  });

  it("refuses an internal event with 403, since only the floor posts one", async () => {
    const response = await injectJson(server(), { method: "POST", url: "/events", headers: authHeaders(), payload: { name: "internal.run.settled", payload: {} } });

    expect(response.statusCode).toBe(403);
  });

  it("enqueues nothing for a refused internal event", async () => {
    await injectJson(server(), { method: "POST", url: "/events", headers: authHeaders(), payload: { name: "internal.run.settled", payload: {} } });

    const response = await injectJson<{ items: unknown[] }>(server(), { method: "GET", url: "/events?name=internal.run.settled", headers: authHeaders() });

    expect(response.result.items).toEqual([]);
  });

  it("returns 400 for an invalid body", async () => {
    const response = await injectJson(server(), { method: "POST", url: "/events", headers: authHeaders(), payload: { payload: {} } });

    expect(response.statusCode).toBe(400);
  });
});

describe("GET /events", () => {
  it("requires at least one filter", async () => {
    const response = await injectJson(server(), { method: "GET", url: "/events", headers: authHeaders() });

    expect(response.statusCode).toBe(400);
  });

  it("filters by run alone", async () => {
    const runId = "00000000-0000-4000-8000-000000000001";
    const posted = await injectJson<{ id: string }>(server(), { method: "POST", url: "/events", headers: authHeaders(), payload: { name: "node.review.start", payload: {}, runId } });

    const response = await injectJson<{ items: { id: string }[] }>(server(), { method: "GET", url: `/events?run=${runId}`, headers: authHeaders() });
    const matchedEvents = response.result.items;

    expect(matchedEvents.map((event) => event.id)).toEqual([posted.result.id]);
  });

  it("filters by name alone", async () => {
    await injectJson(server(), { method: "POST", url: "/events", headers: authHeaders(), payload: { name: "manual.tick", payload: {} } });

    const response = await injectJson<{ items: { name: string }[] }>(server(), { method: "GET", url: "/events?name=manual.tick", headers: authHeaders() });
    const matchedEvents = response.result.items;

    expect(matchedEvents.map((event) => event.name)).toEqual(["manual.tick"]);
  });

  it("filters by since alone, excluding what came before the cursor", async () => {
    const first = await injectJson<{ id: string }>(server(), { method: "POST", url: "/events", headers: authHeaders(), payload: { name: "manual.tick", payload: {} } });
    await injectJson(server(), { method: "POST", url: "/events", headers: authHeaders(), payload: { name: "manual.tick", payload: {} } });

    const response = await injectJson<{ items: unknown[] }>(server(), { method: "GET", url: `/events?since=${first.result.id}`, headers: authHeaders() });

    expect(response.result.items).toHaveLength(1);
  });

  it("filters by station-run alone", async () => {
    const visitId = await openPublisherVisit("publish");
    await injectJson(server(), { method: "POST", url: "/events", headers: authHeaders(), payload: { name: "station_run.reported", payload: { visitId, report: { outcome: "success" } } } });

    const response = await injectJson<{ items: { name: string }[] }>(server(), { method: "GET", url: `/events?station-run=${visitId}`, headers: authHeaders() });
    const matchedEvents = response.result.items;

    expect(matchedEvents.map((event) => event.name)).toEqual(["station_run.reported"]);
  });

  it("combines run and name filters", async () => {
    const runId = "00000000-0000-4000-8000-000000000002";
    await enqueueDispatch([]);
    await injectJson(server(), { method: "POST", url: "/events", headers: authHeaders(), payload: { name: "manual.tick", payload: {} } });

    const response = await injectJson<{ items: { name: string }[] }>(server(), { method: "GET", url: `/events?run=${runId}&name=manual.tick`, headers: authHeaders() });

    expect(response.result.items).toEqual([]);
  });

  it("caps the limit at 200", async () => {
    await pool().query(`insert into events (name, payload) select 'node.review.start', '{}'::jsonb from generate_series(1, 201)`);

    const response = await injectJson<{ items: unknown[] }>(server(), { method: "GET", url: "/events?since=0&limit=9999", headers: authHeaders() });

    expect(response.result.items).toHaveLength(200);
  });
});

describe("POST /events/claim", () => {
  it("returns a dispatch event whose tags the caller offers", async () => {
    await enqueueDispatch(["kind:agent"]);

    const response = await injectJson<{ name: string }[]>(server(), { method: "POST", url: "/events/claim", headers: authHeaders(), payload: { tags: ["kind:agent"], limit: 10 } });

    expect(response.result.map((event) => event.name)).toEqual(["station_run.dispatch"]);
  });

  it("returns 204 when nothing matches", async () => {
    const response = await injectJson(server(), { method: "POST", url: "/events/claim", headers: authHeaders(), payload: { tags: ["kind:service"], limit: 10 } });

    expect(response.statusCode).toBe(204);
  });

  it("does not return an unrelated event name", async () => {
    await injectJson(server(), { method: "POST", url: "/events", headers: authHeaders(), payload: { name: "manual.tick", payload: {} } });

    const response = await injectJson(server(), { method: "POST", url: "/events/claim", headers: authHeaders(), payload: { tags: [], limit: 10 } });

    expect(response.statusCode).toBe(204);
  });
});

describe("POST /events/:id/ack", () => {
  it("acks the claimed event", async () => {
    const id = await enqueueDispatch([]);
    await injectJson(server(), { method: "POST", url: "/events/claim", headers: authHeaders(), payload: { tags: [], limit: 10 } });

    const response = await injectJson(server(), { method: "POST", url: `/events/${id}/ack`, headers: authHeaders() });

    expect(response.statusCode).toBe(204);
  });

  it('answers 404 nothing is at <path> for the id "nope", leaving a claimed event unacked', async () => {
    const id = await enqueueDispatch([]);
    await injectJson(server(), { method: "POST", url: "/events/claim", headers: authHeaders(), payload: { tags: [], limit: 10 } });

    const response = await injectJson(server(), { method: "POST", url: "/events/nope/ack", headers: authHeaders() });
    const event = await injectJson<{ ackedAt: string | null }>(server(), { method: "GET", url: `/events/${id}`, headers: authHeaders() });

    expect({ statusCode: response.statusCode, result: response.result, ackedAt: event.result.ackedAt }).toEqual({
      statusCode: 404,
      result: { type: "about:blank", title: "Not Found", status: 404, detail: "nothing is at /events/nope/ack" },
      ackedAt: null,
    });
  });
});

describe("POST /events/:id/fail", () => {
  it("requeues on a non-permanent failure", async () => {
    const id = await enqueueDispatch([]);

    const response = await injectJson(server(), { method: "POST", url: `/events/${id}/fail`, headers: authHeaders(), payload: { error: "boom", permanent: false } });
    const event = await injectJson<{ deadAt: string | null }>(server(), { method: "GET", url: `/events/${id}`, headers: authHeaders() });

    expect({ statusCode: response.statusCode, deadAt: event.result.deadAt }).toEqual({ statusCode: 204, deadAt: null });
  });

  it("dead-letters immediately when told the failure is permanent", async () => {
    const id = await enqueueDispatch([]);

    await injectJson(server(), { method: "POST", url: `/events/${id}/fail`, headers: authHeaders(), payload: { error: "boom", permanent: true } });
    const event = await injectJson<{ deadAt: string | null }>(server(), { method: "GET", url: `/events/${id}`, headers: authHeaders() });

    expect(event.result.deadAt).not.toBeNull();
  });

  it('answers 404 nothing is at <path> for the id "nope", leaving a queued event untouched', async () => {
    const id = await enqueueDispatch([]);

    const response = await injectJson(server(), { method: "POST", url: "/events/nope/fail", headers: authHeaders(), payload: { error: "boom", permanent: false } });
    const event = await injectJson<{ attempts: number }>(server(), { method: "GET", url: `/events/${id}`, headers: authHeaders() });

    expect({ statusCode: response.statusCode, result: response.result, attempts: event.result.attempts }).toEqual({
      statusCode: 404,
      result: { type: "about:blank", title: "Not Found", status: 404, detail: "nothing is at /events/nope/fail" },
      attempts: 0,
    });
  });
});

describe("POST /events/:id/renew", () => {
  it('answers 404 nothing is at <path> for the id "nope" with or without x-worker-id, leaving a claimed event untouched', async () => {
    const id = await enqueueDispatch([]);
    await injectJson(server(), { method: "POST", url: "/events/claim", headers: { ...authHeaders(), "x-worker-id": "worker-a" }, payload: { tags: [], limit: 10 } });
    const before = await deps().events.get(id);
    const expected = { statusCode: 404, result: { type: "about:blank", title: "Not Found", status: 404, detail: "nothing is at /events/nope/renew" } };

    const withWorker = await injectJson(server(), { method: "POST", url: "/events/nope/renew", headers: { ...authHeaders(), "x-worker-id": "worker-a" } });
    const withoutWorker = await injectJson(server(), { method: "POST", url: "/events/nope/renew", headers: authHeaders() });

    expect({
      withWorker: { statusCode: withWorker.statusCode, result: withWorker.result },
      withoutWorker: { statusCode: withoutWorker.statusCode, result: withoutWorker.result },
      event: await deps().events.get(id),
    }).toEqual({ withWorker: expected, withoutWorker: expected, event: before });
  });
});

describe("visit-token-restricted posts", () => {
  it("refuses an unknown bearer token", async () => {
    const response = await injectJson(server(), { method: "POST", url: "/events", headers: { authorization: "Bearer not-a-real-token" }, payload: { name: "manual.tick", payload: {} } });

    expect(response.statusCode).toBe(401);
  });

  function visitAuth(visitId: string): Record<string, string> {
    const token = mintVisitToken(visitId, FUTURE_DEADLINE, VISIT_TOKEN_SECRET);

    return { authorization: `Bearer ${token}` };
  }

  it("lets a visit token post station_run.reported for its own visit", async () => {
    const visitId = await openPublisherVisit("publish");
    const response = await injectJson(server(), {
      method: "POST",
      url: "/events",
      headers: visitAuth(visitId),
      payload: { name: "station_run.reported", payload: { visitId, report: { outcome: "success" } } },
    });

    expect(response.statusCode).toBe(201);
  });

  it("refuses a visit token posting for a different visit", async () => {
    const response = await injectJson(server(), {
      method: "POST",
      url: "/events",
      headers: visitAuth("visit-1"),
      payload: { name: "station_run.reported", payload: { visitId: "visit-2" } },
    });

    expect(response.statusCode).toBe(403);
  });

  it("refuses a visit token posting any other event name", async () => {
    const response = await injectJson(server(), {
      method: "POST",
      url: "/events",
      headers: visitAuth("visit-1"),
      payload: { name: "manual.tick", payload: {} },
    });

    expect(response.statusCode).toBe(403);
  });
});

describe("POST /events with station_run.reported", () => {
  it("stamps the run of the visit it reports on, so the report shows in that run's events", async () => {
    await deps().definitions.put("line", "line", { entry: "wait", exit: "done", args: {}, nodes: [{ id: "wait", station: "wait" }, { id: "done" }], edges: [] });
    await deps().definitions.put("station", "wait", { kind: "human", outcomes: ["success"], needs: [], produces: [] });
    const { run } = await deps().runs.start({ lineId: "line", repo: "r", startItems: {} });
    const { visit } = await deps().runs.openVisit(run.id, "wait", 1);

    const response = await injectJson<{ runId: string }>(server(), {
      method: "POST",
      url: "/events",
      headers: authHeaders(),
      payload: { name: "station_run.reported", payload: { visitId: visit.id, report: { outcome: "success" } } },
    });

    expect(response.result.runId).toBe(run.id);
  });

  async function postReportToPublisher(report: (visitId: string) => Record<string, unknown>): Promise<PostedReport> {
    const visitId = await openPublisherVisit("publish");

    return postReport(server(), visitId, report(visitId));
  }

  function problem(status: number, title: string, detail: string): Pick<PostedReport, "status" | "body"> {
    return { status, body: { type: "about:blank", title, status, detail } };
  }

  function badRequest(detail: string): Pick<PostedReport, "status" | "body"> {
    return problem(400, "Bad Request", detail);
  }

  it("answers 400 and queues nothing for a report of outcome shipped, which station publisher does not declare", async () => {
    const refusal = await postReportToPublisher((visitId) => ({ visitId, report: { outcome: "shipped" } }));

    expect(refusal).toEqual({ ...badRequest("publish cannot report shipped: its station publisher has the outcomes success, failure"), queued: [] });
  });

  it("answers 400 and queues nothing for a report producing extra, which station publisher does not declare", async () => {
    const refusal = await postReportToPublisher((visitId) => ({ visitId, report: { outcome: "success", produced: { extra: "x" } } }));

    expect(refusal).toEqual({ ...badRequest("extra is not an output of station publisher"), queued: [] });
  });

  it("answers 400 and queues nothing for a report with no outcome", async () => {
    const refusal = await postReportToPublisher((visitId) => ({ visitId, report: {} }));

    expect(refusal).toEqual({ ...badRequest("station_run.reported: report.outcome: Invalid input: expected string, received undefined"), queued: [] });
  });

  it("answers 400 and queues nothing for a report whose visitId not-a-uuid is no uuid", async () => {
    const refusal = await postReport(server(), "not-a-uuid", { visitId: "not-a-uuid", report: { outcome: "success" } });

    expect(refusal).toEqual({ ...badRequest("station_run.reported: visitId: Invalid UUID"), queued: [] });
  });

  it("answers 404 and queues nothing for a report on visit 00000000-0000-4000-8000-0000000000aa, which the floor does not have", async () => {
    const visitId = "00000000-0000-4000-8000-0000000000aa";
    const refusal = await postReport(server(), visitId, { visitId, report: { outcome: "success" } });

    expect(refusal).toEqual({ ...problem(404, "Not Found", `no visit "${visitId}"`), queued: [] });
  });

  it("answers 400 and queues nothing for a report on a visit at the marker node done", async () => {
    const visitId = await openPublisherVisit("done");
    const refusal = await postReport(server(), visitId, { visitId, report: { outcome: "success" } });

    expect(refusal).toEqual({ ...badRequest("node done names no station, so it takes no report"), queued: [] });
  });

  it("answers 400 and queues nothing for the visit token's own report of outcome shipped", async () => {
    const visitId = await openPublisherVisit("publish");
    const visitToken = mintVisitToken(visitId, FUTURE_DEADLINE, VISIT_TOKEN_SECRET);
    const refusal = await postReport(server(), visitId, { visitId, report: { outcome: "shipped" } }, { headers: { authorization: `Bearer ${visitToken}` } });

    expect(refusal).toEqual({ ...badRequest("publish cannot report shipped: its station publisher has the outcomes success, failure"), queued: [] });
  });

  it.each([
    { caller: "the service token", headersOf: () => authHeaders() },
    { caller: "the visit's own visit token", headersOf: (visitId: string) => ({ authorization: `Bearer ${mintVisitToken(visitId, FUTURE_DEADLINE, VISIT_TOKEN_SECRET)}` }) },
  ])("answers 400 and queues nothing when $caller posts a report whose runId is another run's", async ({ headersOf }) => {
    const visitId = await openPublisherVisit("publish");
    const otherVisitId = await openPublisherVisit("publish");
    const [visit, otherVisit] = await Promise.all([deps().runs.visit(visitId), deps().runs.visit(otherVisitId)]);
    const refusal = await postReport(server(), visitId, { visitId, report: { outcome: "success" } }, { headers: headersOf(visitId), runId: otherVisit?.runId });

    expect(refusal).toEqual({ ...badRequest(`visit "${visitId}" is in run "${visit?.runId}", not "${otherVisit?.runId}"`), queued: [] });
  });

  it("answers 201 and queues the report once, stamped with the run, when the service token posts the visit's own runId", async () => {
    const visitId = await openPublisherVisit("publish");
    const visit = await deps().runs.visit(visitId);
    const accepted = await postReport(server(), visitId, { visitId, report: { outcome: "success" } }, { runId: visit?.runId });

    expect(accepted).toMatchObject({ status: 201, body: { runId: visit?.runId }, queued: [{ runId: visit?.runId }] });
  });

  it("answers 201 twice and queues both for the same report of outcome success posted twice", async () => {
    const visitId = await openPublisherVisit("publish");
    const first = await postReport(server(), visitId, { visitId, report: { outcome: "success" } });
    const second = await postReport(server(), visitId, { visitId, report: { outcome: "success" } });

    expect({ statuses: [first.status, second.status], queued: second.queued.length }).toEqual({ statuses: [201, 201], queued: 2 });
  });

  async function postReportAfterDeletingDefinitions(kind: string): Promise<PostedReport> {
    const visitId = await openPublisherVisit("publish");

    await pool().query(`delete from definitions where kind = $1`, [kind]);

    return postReport(server(), visitId, { visitId, report: { outcome: "success" } });
  }

  it("answers 500 and queues nothing for a report on a visit whose station definition is gone", async () => {
    const refusal = await postReportAfterDeletingDefinitions("station");

    expect(refusal).toEqual({ ...problem(500, "Internal Server Error", "An internal server error occurred"), queued: [] });
  });

  it("answers 500 and queues nothing for a report on a visit whose line definition is gone", async () => {
    const refusal = await postReportAfterDeletingDefinitions("line");

    expect(refusal).toEqual({ ...problem(500, "Internal Server Error", "An internal server error occurred"), queued: [] });
  });
});

describe("POST /events/{id}/ack with a cluster token", () => {
  // lore:validates specs/dispatch/spec.md#24
  it("answers 204 for an id the floor does not have", async () => {
    const created = await injectJson<{ token: string }>(server(), { method: "POST", url: "/clusters", headers: authHeaders(), payload: { id: "east", tags: ["kind:agent"] } });
    const response = await injectJson(server(), { method: "POST", url: "/events/900000000000099/ack", headers: { authorization: `Bearer ${created.result.token}` } });

    expect(response.statusCode).toBe(204);
  });
});
