import { describe, expect, it } from "vitest";
import { TAGS, clusterTestServer, type Headers } from "./cluster-caller-fixtures.js";
import { authHeaders, injectJson } from "../test-server.js";

const { server, deps, clusterHeaders, openAgentVisit } = clusterTestServer();

const CLAIM_LIMIT = 10;
const REVIEWER = { settings: { model: "claude-sonnet-4-6", prompt: "Review the change.", image: "agent:1", timeoutMinutes: 30 } };

interface ClaimedEvent {
  id: string;
  name: string;
  payload: { visitId?: string };
}

async function claim(headers: Headers) {
  const response = await injectJson<ClaimedEvent[] | null>(server(), { method: "POST", url: "/events/claim", headers, payload: { tags: [...TAGS, "cluster:east"], limit: CLAIM_LIMIT } });
  const events = response.result ?? [];

  return { status: response.statusCode, events: events.map(({ name, payload }) => ({ name, visitId: payload.visitId })), ids: events.map(({ id }) => id) };
}

function putPaused(payload: { paused: boolean }) {
  return server().inject({ method: "PUT", url: "/clusters/east/paused", headers: authHeaders(), payload });
}

async function dispatchHolders(runId: string) {
  const events = await deps().events.listByRun(runId);

  return events.filter((event) => event.name === "station_run.dispatch").map(({ claimedBy, claimedAt }) => ({ claimedBy, isClaimed: claimedAt !== null }));
}

const namings: { naming: string; headersOf: (east: Headers) => Headers; holder: unknown }[] = [
  { naming: "its cluster token", headersOf: (east) => east, holder: "cluster:east" },
  { naming: "x-floor-cluster beside the service token", headersOf: () => ({ ...authHeaders(), "x-floor-cluster": "east", "x-worker-id": "east-agent" }), holder: "east-agent" },
];

describe("POST /events/claim, by paused cluster east", () => {
  it.each(namings)("returns the abort and leaves the new dispatch queued until resumed, naming it by $naming", async ({ headersOf, holder }) => {
    const headers = headersOf(await clusterHeaders("east"));
    const running = await openAgentVisit();
    await claim(headers);
    await putPaused({ paused: true });
    await deps().runs.cancel(running.runId, "no longer needed");
    const waiting = await openAgentVisit();

    const whilePaused = await claim(headers);
    const held = { waiting: await dispatchHolders(waiting.runId), running: await dispatchHolders(running.runId) };
    await putPaused({ paused: false });
    const resumed = await claim(headers);

    expect({ paused: whilePaused.events, ...held, resumed: resumed.events }).toEqual({
      paused: [{ name: "station_run.abort", visitId: running.visitId }],
      waiting: [{ claimedBy: null, isClaimed: false }],
      running: [{ claimedBy: holder, isClaimed: true }],
      resumed: [{ name: "station_run.dispatch", visitId: waiting.visitId }],
    });
  });

  it("returns agent_definition.changed, then 204 with a dispatch still queued, recording no worker claim", async () => {
    const east = await clusterHeaders("east");
    await putPaused({ paused: true });
    await server().inject({ method: "PUT", url: "/agent-definitions/reviewer", headers: authHeaders(), payload: REVIEWER });
    const waiting = await openAgentVisit();

    const first = await claim(east);
    await Promise.all(first.ids.map((id) => server().inject({ method: "POST", url: `/events/${id}/ack`, headers: east })));
    const second = await claim(east);

    expect({
      first: first.events.map(({ name }) => name),
      second: { status: second.status, events: second.events },
      waiting: await dispatchHolders(waiting.runId),
      recorded: await deps().workerClaims.list(),
    }).toEqual({
      first: ["agent_definition.changed"],
      second: { status: 204, events: [] },
      waiting: [{ claimedBy: null, isClaimed: false }],
      recorded: [],
    });
  });

  it("gives the waiting dispatch to a claim on the service token that names no cluster", async () => {
    await clusterHeaders("east");
    await putPaused({ paused: true });
    const { visitId } = await openAgentVisit();

    const { events } = await claim(authHeaders());

    expect(events).toEqual([{ name: "station_run.dispatch", visitId }]);
  });
});
