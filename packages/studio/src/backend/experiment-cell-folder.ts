import { join } from "node:path";
import type { Cell } from "@re-cinq/floor-pipeline";
import { experimentsDirOf } from "./experiment-file.js";

/** `experiments/<id>/cells/<version>/<task>/<arm>/rep-<n>/`, where a cell's results are kept. */
export function cellFolderOf(collectionDir: string, id: string, version: string, { task, arm, replicate }: Cell): string {
  return join(experimentsDirOf(collectionDir), id, "cells", version, task, arm, `rep-${replicate}`);
}
