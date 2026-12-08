import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SERVICE_TOKEN, startFloorIn } from "./embedded-floor.fixtures.js";
import { floorClientOf } from "./floor-client.js";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

const cleanups: Array<() => Promise<unknown>> = [];

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

describe("floor.workers", () => {
  it("answers the tag, claimedBy and lastClaimAt of a worker that claimed station:fetch-issue on the embedded floor", async () => {
    const stateFolder = mkdtempSync(join(tmpdir(), "floor-workers-"));
    const floor = await startFloorIn(stateFolder);
    const floorConnection = { url: floor.url, token: SERVICE_TOKEN };

    cleanups.push(() => floor.stop(), async () => rmSync(stateFolder, { recursive: true, force: true }));
    await floorClientOf(floorConnection).events.claim({ tags: ["station:fetch-issue"], limit: 10 });

    expect(await answerFrame(JSON.stringify({ id: "w2", type: "floor.workers" }), { ...IDLE_CONTEXT, floorConnection })).toEqual({
      id: "w2",
      type: "result",
      result: [{ tag: "station:fetch-issue", claimedBy: expect.any(String), lastClaimAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/) }],
    });
  });

  it("refuses with the test floor is not running when no test floor is serving", async () => {
    expect(await answerFrame(JSON.stringify({ id: "w1", type: "floor.workers" }), IDLE_CONTEXT)).toEqual({
      id: "w1",
      type: "refused",
      reason: "the test floor is not running",
    });
  });
});
