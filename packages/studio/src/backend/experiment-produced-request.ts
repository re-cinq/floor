import { open, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import { needPathOf } from "@re-cinq/floor-assembly-lines";
import type { CellProducedFile, Request } from "../protocol.js";
import { fileHeadOf, GIVEN_TEXT_LIMIT } from "../test-run/visit-detail.js";
import { cellPlaceOf } from "./experiment-cell-file.js";
import { nodeOf } from "./fixture-requests.js";
import { cellCheckoutFolderOf, cellRunFolderOf } from "./experiments/cell-checkout.js";
import { cellsRootOf } from "./experiments/cells-root.js";
import type { Handler } from "./requests.js";

export type ExperimentProducedRequest = Extract<Request, { type: "experiment.produced" }>;

/** The files the station of one cell declares it produces, as the agent left them in the cell's run folder. */
export const experimentProducedHandler: Handler<ExperimentProducedRequest> = {
  type: "experiment.produced",
  handle: async (context, request) => {
    const { experiment, version } = await cellPlaceOf(context, request);
    const { task, arm, replicate } = request;
    const runFolder = cellRunFolderOf(cellCheckoutFolderOf({ root: cellsRootOf(context.collectionDir), experiment: experiment.id, version, task, arm, replicate }));
    const declared = nodeOf(await context.readCollection(), experiment.line, experiment.station)?.produces.filter(({ kind }) => kind === "file") ?? [];

    return { produced: await Promise.all(declared.map((produce) => producedFileOf(runFolder, needPathOf(produce)))) };
  },
};

async function producedFileOf(runFolder: string, path: string): Promise<CellProducedFile> {
  const file = join(runFolder, path);
  const found = file.startsWith(runFolder + sep) ? await stat(file).catch(() => undefined) : undefined;

  if (!found?.isFile()) return { path, found: false };
  const handle = await open(file, "r");

  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(GIVEN_TEXT_LIMIT), 0, GIVEN_TEXT_LIMIT, 0);
    const { text, binary } = fileHeadOf(buffer.subarray(0, bytesRead), found.size);

    return { path, found: true, ...(binary ? { binary: true as const } : { text }), size: found.size };
  } finally {
    await handle.close();
  }
}
