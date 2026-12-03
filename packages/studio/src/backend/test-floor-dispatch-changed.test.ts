import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ServerFrame } from "../protocol.js";
import { SERVICE_LINE_COLLECTION } from "./test-run.fixtures.js";
import { closeStartedStudios, collectionOnDisk, openClient, startedStudio, type Client } from "./studio.fixtures.js";

afterEach(closeStartedStudios);

const SERVICE_TOKEN = "secret-service-token";

async function studioWithServiceRuns(runCount: number) {
  const dir = collectionOnDisk(SERVICE_LINE_COLLECTION);
  const studio = await startedStudio({ dir, runEnv: { FLOOR_SERVICE_TOKEN: SERVICE_TOKEN } });
  const client = await openClient(studio.url, { token: studio.token });
  await client.nextOfType("hello");
  const runs: { run: string; floorVisitId: string }[] = [];

  for (const index of Array.from(Array(runCount).keys())) {
    const workspace = join(dir, `workspace-${index}`);
    mkdirSync(workspace);
    client.send({ id: `s${index}`, type: "test.start", line: "service-line", workspace, entered: {}, permission: "acceptEdits" });
    const { run } = (await client.nextOfType("result")).result as { run: string };
    client.send({ id: `r${index}`, type: "test.read", run });
    const { visits } = (await client.nextOfType("result")).result as { visits: { floorVisitId?: string }[] };
    runs.push({ run, floorVisitId: visits[0].floorVisitId! });
  }

  return { studio, client, runs };
}

async function framesAfter(client: Client, change: () => void): Promise<ServerFrame[]> {
  const frames: ServerFrame[] = [];
  await settled(client);
  change();
  client.send({ id: "sentinel", type: "test.read", run: "no-such-run" });

  for (let frame = await client.next(); frame.type !== "refused"; frame = await client.next()) frames.push(frame);

  return frames;
}

async function settled(client: Client): Promise<void> {
  client.send({ id: "drain", type: "test.read", run: "no-such-run" });
  for (let frame = await client.next(); !(frame.type === "refused" && frame.id === "drain"); frame = await client.next());
}

describe("studio.dispatchChanged", () => {
  it("sends no frame for no-such-visit", async () => {
    const { studio, client } = await studioWithServiceRuns(1);

    expect(await framesAfter(client, () => studio.dispatchChanged(["no-such-visit"]))).toEqual([]);
  });

  it("sends one test.changed frame per run when two runs each wait at service station builder", async () => {
    const { studio, client, runs } = await studioWithServiceRuns(2);
    const frames = await framesAfter(client, () => studio.dispatchChanged(runs.map(({ floorVisitId }) => floorVisitId)));

    expect(frames.map((frame) => frame.type === "test.changed" && frame.run)).toEqual(runs.map(({ run }) => run));
  });

  it("sends no frame carrying FLOOR_SERVICE_TOKEN or its value when two runs wait at service station builder", async () => {
    const { studio, client, runs } = await studioWithServiceRuns(2);
    const frames = await framesAfter(client, () => studio.dispatchChanged(runs.map(({ floorVisitId }) => floorVisitId)));

    expect(frames.filter((frame) => JSON.stringify(frame).includes("FLOOR_SERVICE_TOKEN") || JSON.stringify(frame).includes(SERVICE_TOKEN))).toEqual([]);
  });

  it("sends one test.changed frame for the run when its visit is named twice in one call", async () => {
    const { studio, client, runs } = await studioWithServiceRuns(1);
    const [{ run, floorVisitId }] = runs;
    const frames = await framesAfter(client, () => studio.dispatchChanged([floorVisitId, floorVisitId]));

    expect(frames.map((frame) => frame.type === "test.changed" && frame.run)).toEqual([run]);
  });
});
