import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { EarlierCell } from "@re-cinq/floor-pipeline";
import { cellResultSchema } from "../../protocol.js";
import { experimentsDirOf } from "../experiment-file.js";

/** The costed cells of any experiment of the pack, at any version: their model, effort and `cost_usd`. */
export function earlierCellsOf(collectionDir: string): EarlierCell[] {
  return cellFilesOf(experimentsDirOf(collectionDir)).flatMap((file) => {
    const parsed = cellResultSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));

    if (!parsed.success || parsed.data.cost_usd === undefined) return [];
    const { model, effort } = parsed.data.fingerprint;

    return [{ model, ...(effort === undefined ? {} : { effort }), costUsd: parsed.data.cost_usd }];
  });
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
