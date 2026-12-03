// A station_run.reported posted to POST /events, for the tests of what the endpoint accepts and refuses.
import type { Server } from "@hapi/hapi";
import { authHeaders, injectJson } from "./test-server.js";

export type PostedReport = { status: number; body: { type: string; title: string; status: number; detail: string }; queued: unknown[] };

type PostOptions = { headers?: Record<string, string>; runId?: string };

/** Posts the report, then reads back what reached the queue for that visit. */
export async function postReport(server: Server, visitId: string, payload: Record<string, unknown>, { headers = authHeaders(), runId }: PostOptions = {}): Promise<PostedReport> {
  const response = await injectJson<PostedReport["body"]>(server, { method: "POST", url: "/events", headers, payload: { name: "station_run.reported", payload, runId } });
  const queued = await injectJson<{ items: unknown[] }>(server, { method: "GET", url: `/events?name=station_run.reported&station-run=${visitId}`, headers: authHeaders() });

  return { status: response.statusCode, body: response.result, queued: queued.result.items };
}
