// Pure: what one claimed event asks the floor to do, read from its name and payload alone.
import { z } from "zod";
import type { FloorEvent, Report, RunRef } from "@floor/store";
import { issuesOf } from "../parse.js";

export type Route =
  | { kind: "report"; visitId: string; report: Report; worker?: string }
  | { kind: "run-event"; run: RunRef; iteration?: number; branch?: number; requestedBy?: string }
  | { kind: "holding"; clusterId: string; definitionId: string; body: Record<string, unknown> }
  | { kind: "outside" }
  | { kind: "invalid"; reason: string };

const reportedPayload = z.object({
  visitId: z.uuid(),
  worker: z.string().optional(),
  report: z.object({
    outcome: z.string().min(1),
    produced: z.record(z.string(), z.string()).optional(),
    sessionRef: z.string().optional(),
    error: z.string().optional(),
  }),
});

export const AGENT_DEFINITION_REPORTED = "agent_definition.reported";

const reportedHoldingPayload = z.object({
  clusterId: z.string().min(1),
  definitionId: z.string().min(1),
  body: z.record(z.string(), z.unknown()),
});

const runRef = z.union([
  z.object({ runId: z.uuid() }),
  z.object({ subjectKey: z.string().min(1), repo: z.string().min(1).nullish() }),
]);

const runEventPayload = z.object({
  iteration: z.number().int().positive().optional(),
  branch: z.number().int().nonnegative().optional(),
  requestedBy: z.string().min(1).optional(),
});

export function routeEvent(event: Pick<FloorEvent, "name" | "payload">): Route {
  if (event.name === "station_run.reported") return routeReported(event.payload);
  if (event.name === AGENT_DEFINITION_REPORTED) return routeHolding(event.payload);
  if (event.name.startsWith("internal.")) return { kind: "outside" };

  return routeRunEvent(event.payload);
}

// Shared with the door that takes a report, so a malformed one is refused in the same words either way.
export function routeReported(payload: unknown): Extract<Route, { kind: "report" | "invalid" }> {
  const parsed = reportedPayload.safeParse(payload);

  if (!parsed.success) return { kind: "invalid", reason: `station_run.reported: ${reasonOf(parsed.error)}` };

  return { kind: "report", ...parsed.data };
}

// What a cluster read back out of its kube for one agent definition.
function routeHolding(payload: unknown): Route {
  const parsed = reportedHoldingPayload.safeParse(payload);

  if (!parsed.success) return { kind: "invalid", reason: `${AGENT_DEFINITION_REPORTED}: ${reasonOf(parsed.error)}` };

  return { kind: "holding", ...parsed.data };
}

// An event that names no run starts no node; one that names a run badly is refused, not guessed at.
function routeRunEvent(payload: unknown): Route {
  if (!namesRun(payload)) return { kind: "outside" };
  const run = runRef.safeParse(payload);
  const parsed = runEventPayload.safeParse(payload);

  if (!run.success) return { kind: "invalid", reason: `run event: ${reasonOf(run.error)}` };
  if (!parsed.success) return { kind: "invalid", reason: `run event: ${reasonOf(parsed.error)}` };

  return { kind: "run-event", run: refOf(run.data), ...parsed.data };
}

// zod keeps only the keys a schema names, so the ref carries nothing else of the payload; a subject naming no repo is one of the runs that have none, whether it leaves `repo` out or says null, which is what a floor answers for such a run.
function refOf(parsed: z.infer<typeof runRef>): RunRef {
  if ("runId" in parsed) return parsed;

  return { subjectKey: parsed.subjectKey, repo: parsed.repo ?? null };
}

function namesRun(payload: unknown): boolean {
  return typeof payload === "object" && payload !== null && ("runId" in payload || "subjectKey" in payload);
}

function reasonOf(error: z.ZodError): string {
  return issuesOf(error).join("; ");
}
