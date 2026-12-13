import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { EarlierCell } from "@re-cinq/floor-pipeline";
import { experimentsDirOf } from "../experiment-file.js";
import { storedCellOf } from "../experiment-results-request.js";

/** The costed cells of any experiment of the pack, at any version: their model, effort and `cost_usd`. A `cell.json` that cannot be read is left out. */
export function earlierCellsOf(collectionDir: string): EarlierCell[] {
  return cellFilesOf(experimentsDirOf(collectionDir))
    .flatMap(storedCellOf)
    .flatMap(({ fingerprint: { model, effort }, cost_usd: costUsd }) => (costUsd === undefined ? [] : [{ model, ...(effort === undefined ? {} : { effort }), costUsd }]));
}

/** Every `<experiment>/cells/<version>/<task>/<arm>/rep-<n>/cell.json` under `experiments/`. */
function cellFilesOf(experiments: string): string[] {
  return foldersIn(experiments).flatMap((experiment) =>
    foldersIn(join(experiment, "cells")).flatMap((version) =>
      foldersIn(version).flatMap((task) => foldersIn(task).flatMap((arm) => foldersIn(arm).map((rep) => join(rep, "cell.json")).filter((file) => existsSync(file)))),
    ),
  );
}

function foldersIn(parent: string): string[] {
  return existsSync(parent) ? readdirSync(parent, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(parent, entry.name)) : [];
}
