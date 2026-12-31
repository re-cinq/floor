// Visits: what a service reads about them, and the brief an executor runs from.
import type { Problem, RecordKind, StationRunRecordView, VisitBrief, VisitCost, VisitView } from "@re-cinq/floor-contracts";
import { FloorProblem, problemOf } from "./problem.js";
import { asked, send, type Reachable } from "./send.js";

const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;
const HTTP_UNPROCESSABLE = 422;

/** A brief is asked for once a dispatch is claimed, and the answer decides what the worker does next. */
export type BriefOutcome =
  | { kind: "brief"; brief: VisitBrief }
  /** The visit already reported, or its run has ended: ack the dispatch and let go of whatever runs it. */
  | { kind: "reported" }
  /** No such visit: dead-letter the dispatch, since trying again will never find it. */
  | { kind: "absent" }
  /** The floor's own configuration cannot brief this visit: dead-letter the dispatch with the reason. */
  | { kind: "refused"; reason: string };

export interface RecordsPage {
  items: StationRunRecordView[];
  /** Null once the records have been read to their end. */
  nextCursor: number | null;
}

export type CostedVisit =VisitView & { cost: VisitCost | null };

export interface StationRunsApi {
  list(query: { run: string; node?: string; open?: boolean }): Promise<CostedVisit[]>;
  get(visitId: string): Promise<CostedVisit | null>;
  brief(visitId: string): Promise<BriefOutcome>;
  records(visitId: string, query: { kind: RecordKind; since?: number; limit?: number }): Promise<RecordsPage>;
}

export function stationRunsApi(floor: Reachable): StationRunsApi {
  return {
    list: async (query) => {
      const page = await asked<{ items: CostedVisit[] }>(floor, { method: "GET", path: "/station-runs", query });

      return page?.items ?? [];
    },
    get: (visitId) => asked<CostedVisit>(floor, { method: "GET", path: `/station-runs/${visitId}` }, [HTTP_NOT_FOUND]),
    brief: (visitId) => briefOutcome(floor, visitId),
    records: async (visitId, query) => (await asked<RecordsPage>(floor, { method: "GET", path: `/station-runs/${visitId}/records`, query }))!,
  };
}

// Which answer it is, is the status: `asked` would collapse the refusals to null, and they mean different things to a claim loop.
export async function briefOutcome(floor: Reachable, visitId: string): Promise<BriefOutcome> {
  const asking = { method: "GET", path: `/station-runs/${visitId}/brief` } as const;
  const response = await send(floor, asking);

  if (response.status === HTTP_CONFLICT) return { kind: "reported" };
  if (response.status === HTTP_NOT_FOUND) return { kind: "absent" };
  if (response.status === HTTP_UNPROCESSABLE) return refusedBy(await problemOf(response));
  if (!response.ok) throw new FloorProblem(await problemOf(response), asking);

  return { kind: "brief", brief: (await response.json()) as VisitBrief };
}

function refusedBy({ detail, title }: Problem): BriefOutcome {
  return { kind: "refused", reason: detail ?? title };
}
