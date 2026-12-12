import { existsSync } from "node:fs";
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";

export function experimentFileOf(collectionDir: string, id: string): string {
  return join(collectionDir, "experiments", id, "experiment.json");
}

export function existingExperimentFileOf(collectionDir: string, id: string): string {
  const file = experimentFileOf(collectionDir, id);

  enforce(existsSync(file), `experiment "${id}" does not exist`);

  return file;
}
