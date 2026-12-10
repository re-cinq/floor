import { readFile, stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { z } from "zod";
import type { Request } from "../protocol.js";
import { homeExpanded } from "./expand-home.js";
import { postToEmbeddedFloor } from "./post-to-embedded-floor.js";
import type { Handler } from "./requests.js";

const storedBlob = z.object({ hash: z.string() });

export type FloorBlobRequest = Extract<Request, { type: "floor.blob" }>;

async function bytesOf({ source }: FloorBlobRequest): Promise<Buffer> {
  if ("text" in source) return Buffer.from(source.text);

  const path = homeExpanded(source.path);
  const isFile = isAbsolute(path) && (await stat(path).then((found) => found.isFile(), () => false));
  enforce(isFile, `no file at ${path}`);

  return readFile(path);
}

export const floorBlobHandler: Handler<FloorBlobRequest> = {
  type: "floor.blob",
  async handle({ floorConnection }, request) {
    const response = await postToEmbeddedFloor(floorConnection, "/blobs", new Uint8Array(await bytesOf(request)), "application/octet-stream");
    const answer = await response.text();
    enforce(response.ok, `the floor refused the blob: ${response.status} ${answer}`);

    return storedBlob.parse(JSON.parse(answer));
  },
};
