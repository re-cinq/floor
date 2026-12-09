import { randomUUID } from "node:crypto";
import type { FloorClient } from "@re-cinq/floor-client";
import { afterEach, describe, expect, it } from "vitest";
import type { BagEntry } from "../test-run/test-run-state.js";
import { SERVICE_TOKEN } from "./embedded-floor.fixtures.js";
import { floorClientOf } from "./floor-client.js";
import { withBlobSizes } from "./floor-blob-size.js";
import { cleanUpFloors, startTempFloor } from "./floor-run-watch.fixtures.js";

const UUID_BYTES = 36;
const UNHELD_HASH = `sha256-${"0".repeat(64)}`;

const fileEntry = (name: string, ref: string): BagEntry => ({ name, kind: "file", ref, by: "build" });

describe("withBlobSizes", () => {
  afterEach(cleanUpFloors);

  it("gives a held file its byte length, and a hash the floor lacks no size", async () => {
    const floor = await startTempFloor();
    const client = floorClientOf({ url: floor.url, token: SERVICE_TOKEN });
    const { hash } = await client.blobs.put(Buffer.from(randomUUID()));
    const held = fileEntry("receipt", hash);
    const lacking = fileEntry("gone", UNHELD_HASH);

    expect(await withBlobSizes(client, [held, lacking])).toEqual([{ ...held, size: UUID_BYTES }, lacking]);
  });

  it("reads the floor once for a hash it already sized", async () => {
    const floor = await startTempFloor();
    const client = floorClientOf({ url: floor.url, token: SERVICE_TOKEN });
    const { hash } = await client.blobs.put(Buffer.from(`cached ${randomUUID()}`));
    const reads: string[] = [];
    const counting: FloorClient = { ...client, blobs: { ...client.blobs, get: (wanted) => (reads.push(wanted), client.blobs.get(wanted)) } };
    const entry = fileEntry("receipt", hash);

    await withBlobSizes(counting, [entry]);
    await withBlobSizes(counting, [entry]);

    expect(reads).toEqual([hash]);
  });
});
