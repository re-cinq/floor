import { createFloorClient, serviceToken, type FloorClient } from "@re-cinq/floor-client";

/** The client that talks to a floor as the studio's service. */
export function floorClientOf({ url, token }: { url: string; token: string }): FloorClient {
  return createFloorClient({ url, token: serviceToken(token) });
}

export async function cancelFloorRun(floor: { url: string; token: string }, run: string): Promise<void> {
  await floorClientOf(floor).runs.cancel(run, "cancelled in floor-studio");
}
