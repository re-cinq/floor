import { describe, expect, it } from "vitest";
import { eventsApi } from "./events.js";
import { reach } from "./send.js";
import { serviceToken } from "./tokens.js";

describe("events.feed", () => {
  it("asks the floor with query station-run=visit-1 for the station run filter", async () => {
    const asked: string[] = [];
    const fetchFn = (async (url: string) => {
      asked.push(url);

      return new Response(JSON.stringify({ items: [], nextCursor: null }), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;

    await eventsApi(reach("http://floor.test", serviceToken("service-token"), { fetchFn })).feed({ stationRun: "visit-1" });

    expect(asked).toEqual(["http://floor.test/events?station-run=visit-1"]);
  });
});
