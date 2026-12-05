import { enforce } from "@re-cinq/floor-assembly-lines";
import type { StudioContext } from "./requests.js";

const TEST_FLOOR_TIMEOUT_MS = 10_000;

export async function postToTestFloor(floorConnection: StudioContext["floorConnection"], path: string, body: BodyInit, contentType: string): Promise<Response> {
  enforce(floorConnection, "the test floor is not running");

  return fetch(`${floorConnection.url}${path}`, {
    method: "POST",
    headers: { "content-type": contentType, authorization: `Bearer ${floorConnection.token}` },
    body,
    signal: AbortSignal.timeout(floorConnection.timeoutMs ?? TEST_FLOOR_TIMEOUT_MS),
  }).catch((error: Error) => {
    throw new Error(`cannot reach the test floor at ${floorConnection.url}: ${error.message}`);
  });
}
