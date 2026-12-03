import type { IncomingMessage, ServerResponse } from "node:http";
import { reportRefusalOf } from "@re-cinq/floor-assembly-lines";
import type { ClaimedEvent } from "@re-cinq/floor-contracts";
import { claimEventsSchema, enqueueEventSchema, failEventSchema, reportedPayloadSchema } from "@re-cinq/floor-pipeline/wire-schemas";
import type { z } from "zod";
import type { BlobStore } from "../test-floor/blob-store.js";
import { workerAnswerOf } from "../test-floor/worker-answer.js";
import { stationAt } from "../test-run/test-line.js";
import type { DispatchQueue } from "../test-floor/dispatch-queue.js";
import { CREATED, answerBadRequest, answerForbidden, answerJson, answerNoContent, answerNotFound, answerRefusalWith, noVisit } from "./floor-answers.js";
import { answerBody, issuesOf } from "./floor-request-body.js";
import type { FloorVisit, FloorVisits } from "./floor-brief-route.js";
import type { ReportFromWorker } from "./floor-visits.js";
import type { Credentials } from "./floor-credentials.js";
import type { Route } from "./floor-route.js";

type PostedEvent = z.infer<typeof enqueueEventSchema>;
type ReportedPayload = z.infer<typeof reportedPayloadSchema>;

interface EventServices {
  queue: DispatchQueue;
  visits: FloorVisits;
  blobs: BlobStore;
  dispatchChanged: (floorVisitIds: string[]) => void;
  reportFromWorker: ReportFromWorker;
}

export const eventRoutesOf = ({ queue, visits, blobs, dispatchChanged, reportFromWorker }: EventServices): Route[] => [
  { method: "POST", pattern: /^\/events$/, visitsToo: true, answer: (request, response, params, credentials) => answerPosted({ request, response, credentials, visits, blobs, reportFromWorker }) },
  {
    method: "POST",
    pattern: /^\/events\/claim$/,
    answer: (request, response) => answerBody(request, response, { schema: claimEventsSchema, invalidDetail: "invalid claim request" }, ({ tags, limit }) => answerClaimed(response, queue.claim(tags, limit, claimantOf(request)), dispatchChanged)),
  },
  {
    method: "POST",
    pattern: /^\/events\/([^/]+)\/ack$/,
    answer: (request, response, [eventId]) => {
      queue.ack(eventId);
      answerNoContent(response);
    },
  },
  {
    method: "POST",
    pattern: /^\/events\/([^/]+)\/fail$/,
    answer: (request, response, [eventId]) =>
      answerBody(request, response, { schema: failEventSchema, invalidDetail: "invalid fail request" }, ({ permanent, error }) => {
        const failedVisitId = queue.fail(eventId, { permanent, error });
        if (failedVisitId) dispatchChanged([failedVisitId]);
        answerNoContent(response);
      }),
  },
];

interface ReportedContext {
  event: PostedEvent;
  visits: FloorVisits;
  blobs: BlobStore;
  reportFromWorker: ReportFromWorker;
}

interface PostedContext extends Omit<ReportedContext, "event"> {
  request: IncomingMessage;
  response: ServerResponse;
  credentials: Credentials;
}

function answerPosted({ request, response, credentials, visits, blobs, reportFromWorker }: PostedContext): Promise<void> {
  return answerBody(request, response, { schema: enqueueEventSchema, invalidDetail: "invalid event" }, (event) => {
    const { name, payload } = event;
    const isForeignVisit = credentials.kind === "visit" && payload.visitId !== credentials.visitId;
    if (name === "station_run.reported" && isForeignVisit) return answerForbidden(response, "a visit token may only post for its own visit");
    if (name === "station_run.reported") return answerReported(response, { event, visits, blobs, reportFromWorker });
    if (credentials.kind === "visit") return answerForbidden(response, "a visit token may only post station_run.reported");
    answerBadRequest(response, "the Studio test floor takes only station_run.reported at POST /events");
  });
}

async function answerReported(response: ServerResponse, { event, visits, blobs, reportFromWorker }: ReportedContext): Promise<void> {
  const parsed = reportedPayloadSchema.safeParse(event.payload);
  if (!parsed.success) return answerBadRequest(response, `station_run.reported: ${issuesOf(parsed.error).join("; ")}`);
  const { visitId, report, worker } = parsed.data;
  const floorVisit = visits.visitOf(visitId);
  if (!floorVisit) return answerNotFound(response, noVisit(visitId));
  const refusal = reportRefusalAt(floorVisit, event.runId, parsed.data);
  if (refusal) return answerBadRequest(response, refusal);
  const { station } = stationAt(floorVisit.run.line, floorVisit.visit.nodeId);
  const answer = workerAnswerOf(station, report, blobs.storedPathOf);
  if (typeof answer === "string") return answerBadRequest(response, answer);
  await reportFromWorker(visitId, answer, worker).then(
    () => answerJson(response, event, CREATED),
    answerRefusalWith(response, answerBadRequest),
  );
}

function reportRefusalAt({ run: { line }, runId: visitRunId, visit }: FloorVisit, runId: string | undefined, { visitId, report }: ReportedPayload): string | undefined {
  if (runId !== undefined && runId !== visitRunId) return `visit "${visitId}" is in run "${visitRunId}", not "${runId}"`;

  return reportRefusalOf({ line: line.body, nodeId: visit.nodeId, stationOf: (stationId) => line.stations.get(stationId), report });
}

function answerClaimed(response: ServerResponse, claimed: ClaimedEvent[], dispatchChanged: (floorVisitIds: string[]) => void): void {
  const handedOutVisitIds = claimed.flatMap((event) => (event.name === "station_run.dispatch" ? [event.payload.visitId] : []));
  if (handedOutVisitIds.length > 0) dispatchChanged(handedOutVisitIds);
  if (claimed.length === 0) return answerNoContent(response);
  answerJson(response, claimed);
}

function claimantOf(request: IncomingMessage): string | undefined {
  const workerHeader = request.headers["x-worker-id"];

  return typeof workerHeader === "string" ? workerHeader : request.socket.remoteAddress;
}
