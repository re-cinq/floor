import { startRunSchema } from "@re-cinq/floor-pipeline/wire-schemas";
import { answerBadRequest, answerConflict, answerJson, answerNotFound, answerRefusalWith, CREATED } from "./floor-answers.js";
import type { FloorVisits } from "./floor-brief-route.js";
import type { StartFromVisit } from "./floor-visits.js";
import { answerBody } from "./floor-request-body.js";
import type { Route } from "./floor-route.js";

export const startRouteOf = (visits: FloorVisits, startFromVisit: StartFromVisit): Route => ({
  method: "POST",
  pattern: /^\/assembly-lines\/([^/]+)\/start$/,
  visitsToo: true,
  answer: (request, response, params, credentials) =>
    answerBody(request, response, { schema: startRunSchema, invalidDetail: "invalid start request" }, async (body) => {
      if (credentials.kind !== "visit") return answerBadRequest(response, "the Studio test floor starts a run only from a visit's token");
      const floorVisit = visits.visitOf(credentials.visitId);

      if (!floorVisit) return answerNotFound(response, `no station run "${credentials.visitId}"`);
      if (floorVisit.ended) return answerConflict(response, `station run "${credentials.visitId}" is already done, so it starts no run`);
      if (body.entry !== undefined) return answerBadRequest(response, "the Studio test floor starts a line at its entry");
      await startFromVisit(floorVisit, params[0], body.startItems).then(
        (run) => answerJson(response, { joined: false, run }, CREATED),
        answerRefusalWith(response, answerBadRequest),
      );
    }),
});
