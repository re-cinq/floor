import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";

export function experimentFileOf(collectionDir: string, id: string): string {
  return join(collectionDir, "experiments", id, "experiment.json");
}

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function enforceExperimentId(id: string): void {
  enforce(SAFE_ID.test(id), `experiment id "${id}" must be letters, digits, dots, dashes and underscores`);
}

export function existingExperimentFileOf(collectionDir: string, id: string): string {
  enforceExperimentId(id);

  const file = experimentFileOf(collectionDir, id);

  enforce(existsSync(file), `experiment "${id}" does not exist`);

  return file;
}

/** The json of an existing experiment, as stored and not yet checked against the schema. */
export function readStoredExperiment(collectionDir: string, id: string): unknown {
  return JSON.parse(readFileSync(existingExperimentFileOf(collectionDir, id), "utf8"));
}
