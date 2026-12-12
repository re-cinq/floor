import { join } from "node:path";

export function experimentFileOf(collectionDir: string, id: string): string {
  return join(collectionDir, "experiments", id, "experiment.json");
}
