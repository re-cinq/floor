import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createRecordsSchema } from "@re-cinq/floor-pipeline/wire-schemas";
import { answerJson, answerNotFound, CREATED, noVisit } from "./floor-answers.js";
import type { FloorVisits } from "./floor-brief-route.js";
import { answerBody } from "./floor-request-body.js";
import { forOwnVisit, type Route } from "./floor-route.js";
import { visitFolderOf } from "./test-run-visit-files.js";

export const recordsRouteOf = (visits: FloorVisits): Route => ({
  method: "POST",
  pattern: /^\/station-runs\/([^/]+)\/records$/,
  visitsToo: true,
  answer: (request, response, params, credentials) =>
    forOwnVisit((own, floorVisitId) =>
      answerBody(request, own, { schema: createRecordsSchema, invalidDetail: "invalid records" }, async ({ records }) => {
        const known = visits.visitOf(floorVisitId);

        if (!known) return answerNotFound(own, noVisit(floorVisitId));
        const folder = visitFolderOf(known.runFolder, known.visit.id);

        await mkdir(folder, { recursive: true });
        await appendFile(join(folder, "records.jsonl"), records.map((record) => `${JSON.stringify(record)}\n`).join(""));
        answerJson(own, { items: records }, CREATED);
      }),
    )(request, response, params, credentials),
});
