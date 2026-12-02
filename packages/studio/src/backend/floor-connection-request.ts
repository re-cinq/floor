import { enforce } from "@re-cinq/floor-assembly-lines";
import type { Request } from "../protocol.js";
import type { Handler } from "./requests.js";

export type FloorConnectionRequest = Extract<Request, { type: "floor.connection" }>;

export const floorConnectionHandler: Handler<FloorConnectionRequest> = {
  type: "floor.connection",
  async handle({ floorConnection }) {
    enforce(floorConnection, "the test floor is not running");

    return floorConnection;
  },
};
