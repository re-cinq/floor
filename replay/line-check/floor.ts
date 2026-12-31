// An empty floor of the real routes over its stores, and the put of a line through its route.
import { floorBackends, serviceHeaders, type FloorBackend, type ReplayedFloor } from "../blobs/floor.js";
import { FIXED_NOW } from "../../packages/store/src/store-harness.fixtures.js";
import type { LineBody } from "../../packages/store/src/types.js";

export { floorBackends, type FloorBackend, type ReplayedFloor };

export const emptyFloor = (backend: FloorBackend): Promise<ReplayedFloor> => backend.empty(() => FIXED_NOW, 0);

export async function postLine({ server }: ReplayedFloor, id: string, body: LineBody) {
  const answer = await server.inject({ method: "POST", url: "/assembly-lines", headers: serviceHeaders(), payload: { id, ...body } });

  return { status: answer.statusCode, errors: (answer.result as { errors?: string[] }).errors ?? [] };
}
