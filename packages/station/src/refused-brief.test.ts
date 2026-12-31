import type { Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { floorServer, listen, type Received } from "./floor-server.fixtures.js";
import { defineStation } from "./index.js";

const reason = 'MCP server "search" asks for a gateway token, and this floor has no key to sign one with: set FLOOR_GATEWAY_SIGNING_KEY';

describe("defineStation against a floor that refuses its brief", () => {
  let floor: Server;

  afterEach(() => {
    floor.close();
  });

  it("fails dispatch event-1 for good with the reason of the 422, without running the handler", async () => {
    const received: Received[] = [];
    const handled: string[] = [];

    floor = floorServer(received, undefined, {}, { briefRefusal: reason });
    const floorUrl = await listen(floor);

    const handle = async ({ visitId }: { visitId: string }) => {
      handled.push(visitId);

      return { outcome: "success" };
    };

    const station = defineStation("publisher", handle, { floorUrl, token: "service-token", start: false, onError: () => undefined });

    await station.once();
    const settled = received.filter((call) => /^\/events\/event-1\/(ack|fail)$/.test(call.path));

    expect({ handled, settled: settled.map(({ path, body }) => ({ path, body })) }).toEqual({ handled: [], settled: [{ path: "/events/event-1/fail", body: { error: reason, permanent: true } }] });
  });
});
