import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";

export function experimentsDirOf(collectionDir: string): string {
  return join(collectionDir, "experiments");
}

export function experimentFileOf(collectionDir: string, id: string): string {
  return join(experimentsDirOf(collectionDir), id, "experiment.json");
}

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Refuses a task id or arm key that is not one safe path segment, since cell folders are built from it. */
export function enforceCellSegment(kind: "task" | "arm", segment: string): void {
  enforce(SAFE_ID.test(segment), `${kind} "${segment}" must be letters, digits, dots, dashes and underscores`);
}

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

/** Stores the experiment as pretty json under its folder name, which is its id whatever the body says. */
export function writeExperimentFile(file: string, id: string, experiment: object): void {
  writeFileSync(file, `${JSON.stringify({ ...experiment, id }, null, 2)}\n`);
}
