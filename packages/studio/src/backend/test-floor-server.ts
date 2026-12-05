// The test floor: the station-facing part of the floor's API, served over plain HTTP on the loopback address behind a service token, so a custom station's worker can be tested locally.
import { createServer } from "node:http";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { closeServer, listenOnLoopback, LOOPBACK } from "../shell/loopback-server.js";
import type { BlobStore } from "../test-floor/blob-store.js";
import type { DispatchQueue } from "../test-floor/dispatch-queue.js";
import type { VisitTokens } from "../test-floor/visit-tokens.js";
import { blobRoutesOf } from "./floor-blob-routes.js";
import type { ReportFromWorker, StartFromVisit } from "./floor-visits.js";
import { briefRouteOf, type FloorVisits, type GivenNeeds } from "./floor-brief-route.js";
import { recordsRouteOf } from "./floor-records-route.js";
import { startRouteOf } from "./floor-start-route.js";
import { answerInternalError, answerUnauthorized } from "./floor-answers.js";
import { credentialsOf } from "./floor-credentials.js";
import { eventRoutesOf } from "./floor-event-routes.js";
import { answerServed, type Route } from "./floor-route.js";

export type { FloorVisit, FloorVisits } from "./floor-brief-route.js";

export interface TestFloorOptions {
  port: number;
  token: string;
  /** What a claim is answered from. */
  queue: DispatchQueue;
  visits: FloorVisits;
  tokens: VisitTokens;
  blobs: BlobStore;
  /** Told which visits a claim handed a dispatch to. */
  dispatchChanged: (floorVisitIds: string[]) => void;
  /** Hands a worker's report to the run that owns the visit. */
  reportFromWorker: ReportFromWorker;
  /** Starts a run of a line for a worker, from its visit. */
  startFromVisit: StartFromVisit;
}

export interface TestFloor {
  /** `http://127.0.0.1:<port>`: where a worker sends its requests. */
  url: string;
  close(): Promise<void>;
}

export async function startTestFloor({ port, token, queue, visits, tokens, blobs, dispatchChanged, reportFromWorker, startFromVisit }: TestFloorOptions): Promise<TestFloor> {
  enforce(token !== "", "the test floor needs a service token to start");
  const own = { url: "" };
  const givenNeeds: GivenNeeds = new Map();
  const routes: Route[] = [...eventRoutesOf({ queue, visits, blobs, dispatchChanged, reportFromWorker }), briefRouteOf({ visits, tokens, blobs, givenNeeds, floorUrl: () => own.url }), ...blobRoutesOf({ blobs, givenNeeds }), recordsRouteOf(visits), startRouteOf(visits, startFromVisit)];
  const server = createServer((request, response) => {
    const credentials = credentialsOf(request, { token, tokens });

    if (!credentials) return answerUnauthorized(response);
    answerServed(routes, credentials, request, response).catch(() => answerInternalError(response));
  });
  const boundPort = await listenOnLoopback(server, port).catch((error: NodeJS.ErrnoException) => {
    throw error.code === "EADDRINUSE" ? new Error(`the test floor cannot listen on ${LOOPBACK}:${port}: the port is in use; pass --floor-port <n> to use another`) : error;
  });

  own.url = `http://${LOOPBACK}:${boundPort}`;

  return { url: own.url, close: () => closeServer(server) };
}
