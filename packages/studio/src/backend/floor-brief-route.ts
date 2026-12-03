import type { ServerResponse } from "node:http";
import type { BlobStore } from "../test-floor/blob-store.js";
import type { VisitBrief } from "@re-cinq/floor-contracts";
import { visitBriefOf } from "../test-floor/visit-brief.js";
import type { VisitTokens } from "../test-floor/visit-tokens.js";
import type { TestRun, VisitState } from "../test-run/test-visit.js";
import type { TestRunStart } from "./test-run-session.js";
import { answerConflict, answerJson, answerNotFound, answerRefusalWith } from "./floor-answers.js";
import { forOwnVisit, type Route } from "./floor-route.js";

export interface FloorVisit {
  run: TestRun;
  runId: string;
  visit: VisitState;
  ended: boolean;
  runFolder: string;
  permission: TestRunStart["permission"];
}

export interface FloorVisits {
  visitOf(floorVisitId: string): FloorVisit | undefined;
}

export type GivenNeeds = Map<string, VisitBrief["needs"]>;

export interface BriefServices {
  visits: FloorVisits;
  tokens: VisitTokens;
  blobs: BlobStore;
  givenNeeds: GivenNeeds;
  floorUrl(): string;
}

export const briefRouteOf = (services: BriefServices): Route => ({
  method: "GET",
  pattern: /^\/station-runs\/([^/]+)\/brief$/,
  visitsToo: true,
  answer: forOwnVisit((response, floorVisitId) => answerBrief(response, floorVisitId, services)),
});

async function answerBrief(response: ServerResponse, floorVisitId: string, { visits, tokens, blobs, givenNeeds, floorUrl }: BriefServices): Promise<void> {
  const known = visits.visitOf(floorVisitId);

  if (!known) return answerNotFound(response, `no station run "${floorVisitId}" to dispatch`);
  if (known.ended) return answerConflict(response, `station run "${floorVisitId}" is already done`);
  await visitBriefOf({ ...known, floorUrl: floorUrl(), mintToken: () => tokens.mint(floorVisitId), blobs }).then(
    (brief) => {
      givenNeeds.set(floorVisitId, brief.needs);
      answerJson(response, brief);
    },
    answerRefusalWith(response, answerConflict),
  );
}
