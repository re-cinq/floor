import { readFile } from "node:fs/promises";
import type { Report } from "@re-cinq/floor-contracts";
import { createFloorClient, serviceToken } from "@re-cinq/floor-client";
import { standInReport, type StandInAnswer, type SuppliedFile } from "../test-run/stand-in-report.js";
import type { TestLine } from "../test-run/test-line.js";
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

export async function postFloorReport({ url, token }: FollowedFloorRun["floor"], { run, visit, report, files = {} }: FloorReportPost): Promise<void> {
  const client = createFloorClient({ url, token: serviceToken(token) });
  const blobs = await Promise.all(Object.entries(files).map(async ([name, file]): Promise<[string, string]> => [name, (await client.blobs.put(await bytesOf(file))).hash]));

  await client.events.post({ name: "station_run.reported", runId: run, payload: { visitId: visit, report: reportWithBlobs(report, blobs) } });
}

async function bytesOf(file: SuppliedFile): Promise<Uint8Array> {
  return "picked" in file ? readFile(file.picked) : Buffer.from(file.pasted);
}
