import type { IncomingMessage, ServerResponse } from "node:http";
import type { ClaimedEvent } from "@re-cinq/floor-contracts";
import { claimEventsSchema, failEventSchema } from "@re-cinq/floor-pipeline/wire-schemas";
import type { DispatchQueue } from "../test-floor/dispatch-queue.js";
import { answerJson, answerNoContent } from "./floor-answers.js";
import { answerBody } from "./floor-request-body.js";
import type { Route } from "./floor-route.js";

export const eventRoutesOf = (queue: DispatchQueue, dispatchChanged: (floorVisitIds: string[]) => void): Route[] => [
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
