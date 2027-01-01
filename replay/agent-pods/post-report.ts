// A visit's report as the floor takes it: posted to POST /events under the visit's key, so a repeat reaches the store no second time.
import type { Server } from "@hapi/hapi";
import { reportKey } from "@re-cinq/floor-assembly-lines";
import type { Report } from "@re-cinq/floor-contracts";

const SERVER_ERROR = 500;

export async function postReport({ server }: { server: Server }, headers: Record<string, string>, visitId: string, report: Report): Promise<void> {
  const payload = { name: "station_run.reported", payload: { visitId, report }, dedupeKey: reportKey(visitId) };
  const response = await server.inject({ method: "POST", url: "/events", headers, payload });

  if (response.statusCode >= SERVER_ERROR) throw new Error(`the report was answered ${response.statusCode}`);
}
