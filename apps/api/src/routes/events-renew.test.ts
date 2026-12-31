import { describe, expect, it } from "vitest";
import { EventStore } from "@floor/store";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";

const { server, pool } = setupTestServer();
const BEFORE_STALE = new Date("2025-12-31T23:54:00Z");

function workerHeaders(worker: string): Record<string, string> {
  return { ...authHeaders(), "x-worker-id": worker };
}

async function enqueueClaimedSixMinutesAgo(worker: string): Promise<string> {
  const events = new EventStore({ connection: pool(), now: () => BEFORE_STALE });
  const { id } = await events.enqueue({ name: "station_run.dispatch", payload: { visitId: "v1" } });

  await events.claim({ names: ["station_run.dispatch"], limit: 1, claimedBy: worker });

  return id;
}

describe("POST /events/:id/renew", () => {
  it("answers 409 to worker-a once worker-b has taken over its six minute old claim", async () => {
    const id = await enqueueClaimedSixMinutesAgo("worker-a");
    const takeover = await injectJson<{ id: string }[]>(server(), { method: "POST", url: "/events/claim", headers: workerHeaders("worker-b"), payload: { tags: [], limit: 1 } });

    const response = await injectJson(server(), { method: "POST", url: `/events/${id}/renew`, headers: workerHeaders("worker-a") });

    expect({ takenOver: takeover.result.map((event) => event.id), statusCode: response.statusCode, body: response.result }).toMatchObject({
      takenOver: [id],
      statusCode: 409,
      body: { type: "about:blank", title: "Conflict", status: 409 },
    });
  });
});
