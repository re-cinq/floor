// The clusters of every floor in floors.json, asked afresh on each call, all floors at once.
import type { FloorClient } from "@re-cinq/floor-client";
import type { ClusterListing, Request } from "../protocol.js";
import { floorClientOf } from "./floor-client.js";
import { readFloors, type FloorEntry } from "./floors-file.js";
import type { Handler } from "./requests.js";

export type ClustersListRequest = Extract<Request, { type: "clusters.list" }>;

type FloorListing = ClusterListing["floors"][number];

const FLOOR_TIMEOUT_MS = 5000;
const LIVE_WITHIN_MS = 10_000;
const CLUSTER_TAG = "cluster:";

export const clustersListHandler: Handler<ClustersListRequest> = {
  type: "clusters.list",
  handle: async (context) => {
    const { floors, problem } = readFloors();
    const listed = await Promise.all(floors.map((floor) => listFloor(floor, context.waits?.floorAnswerMs)));

    return problem === undefined ? { floors: listed } : { floors: listed, problem };
  },
};

async function listFloor(floor: FloorEntry, answerMs: number | undefined): Promise<FloorListing> {
  const token = process.env[floor.token_env];

  if (token === undefined || token === "") return { name: floor.name, problem: `${floor.token_env} is not set`, clusters: [] };

  const client = floorClientOf({ url: floor.url, token });

  try {
    return { name: floor.name, clusters: await withinTimeout(readClusters(client), answerMs) };
  } catch {
    return { name: floor.name, problem: `${floor.name} cannot be reached`, clusters: [] };
  }
}

async function readClusters(client: FloorClient): Promise<FloorListing["clusters"]> {
  const [version, workers] = await Promise.all([client.health.version(), client.workers.list()]);
  const now = Date.now();
  const claims = new Map(workers.map((worker) => [worker.tag, Date.parse(worker.lastClaimAt)]));

  const rows = version.clusters.map(({ id, lastSeenAt }) => ({ id, live: now - (claims.get(`${CLUSTER_TAG}${id}`) ?? Number.NEGATIVE_INFINITY) <= LIVE_WITHIN_MS, last_seen_at: lastSeenAt }));

  return rows.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
}

export function withinTimeout<Result>(pending: Promise<Result>, limitMs: number = FLOOR_TIMEOUT_MS): Promise<Result> {
  let timer: NodeJS.Timeout | undefined;
  const expiry = new Promise<never>((resolve, reject) => {
    timer = setTimeout(() => reject(new Error("timed out")), limitMs);
  });

  return Promise.race([pending, expiry]).finally(() => clearTimeout(timer));
}
