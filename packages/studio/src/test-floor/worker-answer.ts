import type { StationBody } from "@re-cinq/floor-contracts";
import type { StandInAnswer, SuppliedFile } from "../test-run/stand-in-report.js";

interface WorkerReport {
  outcome: string;
  produced?: Record<string, string>;
}

export function workerAnswerOf(station: StationBody, { outcome, produced = {} }: WorkerReport, storedPathOf: (hash: string) => string | undefined): StandInAnswer | string {
  const { produces } = station;
  const fileNames = new Set(produces.filter(({ kind }) => kind === "file").map(({ name }) => name));
  const entries = Object.entries(produced);
  const files: Record<string, SuppliedFile> = {};

  for (const [name, hash] of entries.filter(([producedName]) => fileNames.has(producedName))) {
    const picked = storedPathOf(hash);
    if (picked === undefined) return `${name}: no blob "${hash}"`;
    files[name] = { picked };
  }

  return { outcome, produced: Object.fromEntries(entries.filter(([name]) => !fileNames.has(name))), files };
}
