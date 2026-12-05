import type { Request } from "../protocol.js";
import { postToTestFloor } from "./post-to-test-floor.js";
import type { Handler } from "./requests.js";

export type FloorPostRequest = Extract<Request, { type: "floor.post" }>;

export const floorPostHandler: Handler<FloorPostRequest> = {
  type: "floor.post",
  async handle({ floorConnection }, { text }) {
    const response = await postToTestFloor(floorConnection, "/events", text, "application/json");

    return { status: response.status, body: await response.text() };
  },
};
