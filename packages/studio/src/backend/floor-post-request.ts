import type { Request } from "../protocol.js";
import { postToEmbeddedFloor } from "./post-to-embedded-floor.js";
import type { Handler } from "./requests.js";

export type FloorPostRequest = Extract<Request, { type: "floor.post" }>;

export const floorPostHandler: Handler<FloorPostRequest> = {
  type: "floor.post",
  async handle({ floorConnection }, { text }) {
    const response = await postToEmbeddedFloor(floorConnection, "/events", text, "application/json");

    return { status: response.status, body: await response.text() };
  },
};
