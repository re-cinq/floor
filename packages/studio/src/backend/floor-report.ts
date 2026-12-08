import { readFile } from "node:fs/promises";
import type { Report } from "@re-cinq/floor-contracts";
import { standInReport, type StandInAnswer, type SuppliedFile } from "../test-run/stand-in-report.js";
import { isBlobHash } from "../test-run/blob-hash.js";
import type { TestLine } from "../test-run/test-line.js";
import { floorClientOf } from "./floor-client.js";
import type { FollowedFloorRun } from "./requests.js";
import { enforcePickedFilesOnDisk } from "./test-run-supplied-files.js";

export interface FloorReportPost {
  run: string;
  visit: string;
  report: Report;
  files?: Readonly<Record<string, SuppliedFile>>;
}

/** The answer's report once its picked files are on disk and the station accepts it. */
export function checkedReportOf(line: TestLine, nodeId: string, answer: StandInAnswer): Report {
  enforcePickedFilesOnDisk(answer.files ?? {});

  return standInReport(line, nodeId, answer);
}

export function reportWithBlobs(report: Report, blobs: readonly (readonly [string, string])[]): Report {
  return blobs.length === 0 ? report : { ...report, produced: { ...report.produced, ...Object.fromEntries(blobs) } };
}

export async function postFloorReport(floor: FollowedFloorRun["floor"], { run, visit, report, files = {} }: FloorReportPost): Promise<void> {
  const client = floorClientOf(floor);
  const blobs = await Promise.all(Object.entries(files).map(async ([name, file]): Promise<[string, string]> => [name, await blobHashOfFile(client, file)]));

  await client.events.post({ name: "station_run.reported", runId: run, payload: { visitId: visit, report: reportWithBlobs(report, blobs) } });
}

async function blobHashOfFile(client: ReturnType<typeof floorClientOf>, file: SuppliedFile): Promise<string> {
  if ("picked" in file && isBlobHash(file.picked)) return file.picked;

  return (await client.blobs.put("picked" in file ? await readFile(file.picked) : Buffer.from(file.pasted))).hash;
}
