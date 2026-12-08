import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { SERVICE_TOKEN, relayedFloor, startFloorIn } from "./embedded-floor.fixtures.js";
import { closeStartedStudios, collectionOnDisk, openClient, startedStudio } from "./studio.fixtures.js";
import { emptyWorkspace, KEYED_SERVICE_COLLECTION } from "../shell/studio-command-floor-test-start.fixtures.js";
import { changedFrame } from "./test-run-session.fixtures.js";

const cleanups: Array<() => Promise<unknown>> = [];

afterEach(async () => {
  await closeStartedStudios();
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

async function studioOnRelayedFloor(prefix: string, options?: { holdWatches?: boolean }) {
  const stateFolder = mkdtempSync(join(tmpdir(), prefix));
  const floor = await startFloorIn(stateFolder);
  const relay = await relayedFloor(floor, options);

  cleanups.push(relay.close, () => floor.stop(), async () => rmSync(stateFolder, { recursive: true, force: true }));
  const studio = await startedStudio({ dir: collectionOnDisk(KEYED_SERVICE_COLLECTION), origins: [] });

  studio.serveFloor({ url: relay.url, token: SERVICE_TOKEN, embedded: true });
  const client = await openClient(studio.url, { token: studio.token });

  client.send({ id: "t1", type: "test.start", line: "service-line", workspace: emptyWorkspace(), entered: { ticket: "T-1" }, permission: "acceptEdits" });

  return { studio, client, relay };
}

describe("reading a just-started floor run", () => {
  it("answers a running state with no visits when the run is read before the floor's first frame", async () => {
    const { client } = await studioOnRelayedFloor("floor-read-before-frame-", { holdWatches: true });
    const { result } = await client.nextOfType("result");
    const { run, folder } = result as { run: string; folder: string };

    client.send({ id: "t2", type: "test.read", run });

    expect(await client.next()).toMatchObject({ id: "t2", type: "result", result: { folder, lineId: "service-line", status: "running", visits: [] } });
  }, 15000);
});

describe("closing the studio", () => {
  it("leaves no live watch open on the floor when a followed run is still waiting", async () => {
    const { studio, client, relay } = await studioOnRelayedFloor("floor-follow-close-");

    await changedFrame(client, "waiting");
    const whileOpen = relay.liveWatches();

    await studio.close();
    await vi.waitFor(() => enforce(relay.liveWatches() === 0, "a watch is still open"), { timeout: 3000 }).catch(() => undefined);

    expect({ watchedWhileOpen: whileOpen > 0, watchedAfterClose: relay.liveWatches() }).toEqual({ watchedWhileOpen: true, watchedAfterClose: 0 });
  }, 15000);
});
