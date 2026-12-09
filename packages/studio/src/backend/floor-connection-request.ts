import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { Request } from "../protocol.js";
import { FLOOR_ENV_FILE } from "./floor-env.js";
import type { Handler } from "./requests.js";
import { STORE_FOLDER } from "./store-folder.js";

export type FloorConnectionRequest = Extract<Request, { type: "floor.connection" }>;

export const floorConnectionHandler: Handler<FloorConnectionRequest> = {
  type: "floor.connection",
  async handle({ floorConnection, collectionDir }) {
    enforce(floorConnection, "the test floor is not running");

    return { ...floorConnection, envPath: join(collectionDir, STORE_FOLDER, FLOOR_ENV_FILE) };
  },
};
