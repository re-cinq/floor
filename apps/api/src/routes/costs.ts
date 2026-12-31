// Cost rollups (docs/api_sketch.md, "Costs"): a read over CostsStore.summary. A service's alone, as every route is that does not say otherwise.
import type { Request, ResponseToolkit, Server } from "@hapi/hapi";
import type { CostsFilter, CostsGroupBy } from "@floor/store";
import type { Deps } from "../deps.js";
import { parseBody } from "../parse.js";
import { badRequest } from "../problem.js";
import { dateOf } from "./date-of.js";
import { costsQuerySchema } from "./query.js";

const GROUP_BY_VALUES: CostsGroupBy[] = ["day", "line", "station", "model", "run", "billing_mode"];

export function registerCostsRoutes(server: Server, deps: Deps): void {
  server.route({ method: "GET", path: "/costs", handler: (request, toolkit) => summary(deps, request, toolkit) });
}

async function summary(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const query = request.query as Record<string, string | undefined>;
  const filter = filterFrom(query);

  const parsed = parseBody(costsQuerySchema, query);

  if (!parsed.success) return badRequest(toolkit, "invalid query", parsed.errors);
  if (!hasFilter(filter)) return badRequest(toolkit, "at least one filter is required: run, repo, line, station, since, or until");
  const groupBy = groupByOf(query.group);

  if (!groupBy) return badRequest(toolkit, "group is required: day, line, station, model, run, or billing_mode");

  return { items: await deps.costs.summary(filter, groupBy) };
}

function filterFrom(query: Record<string, string | undefined>): CostsFilter {
  return { runId: query.run, repo: query.repo, lineId: query.line, station: query.station, since: dateOf(query.since), until: dateOf(query.until) };
}

function hasFilter(filter: CostsFilter): boolean {
  return Object.values(filter).some((value) => value !== undefined);
}

function groupByOf(value: string | undefined): CostsGroupBy | undefined {
  return GROUP_BY_VALUES.find((candidate) => candidate === value);
}
