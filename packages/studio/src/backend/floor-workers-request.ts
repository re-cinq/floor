import { enforce } from "@re-cinq/floor-assembly-lines";
import type { Request } from "../protocol.js";
import { floorClientOf } from "./floor-client.js";
import type { Handler } from "./requests.js";

export type FloorWorkersRequest = Extract<Request, { type: "floor.workers" }>;

export const floorWorkersHandler: Handler<FloorWorkersRequest> = {
  type: "floor.workers",
  async handle({ floorConnection }) {
    enforce(floorConnection, "the test floor is not running");

    return floorClientOf(floorConnection).workers.list();
  },
};
