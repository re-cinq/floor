import { enforce } from "@re-cinq/floor-assembly-lines";
import type { Request } from "../protocol.js";
import type { Handler } from "./requests.js";

const FLOOR_POST_TIMEOUT_MS = 10_000;

export type FloorPostRequest = Extract<Request, { type: "floor.post" }>;

export const floorPostHandler: Handler<FloorPostRequest> = {
  type: "floor.post",
  async handle({ floorConnection }, { text }) {
    enforce(floorConnection, "the test floor is not running");

    const response = await fetch(`${floorConnection.url}/events`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${floorConnection.token}` },
      body: text,
      signal: AbortSignal.timeout(floorConnection.timeoutMs ?? FLOOR_POST_TIMEOUT_MS),
    }).catch((error: Error) => {
      throw new Error(`cannot reach the test floor at ${floorConnection.url}: ${error.message}`);
    });

    return { status: response.status, body: await response.text() };
  },
};
