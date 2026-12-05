// Reads a past test run's state back from its folder: run.json, timeline.jsonl, visits/*/visit.json and the definitions/ snapshot.
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { pastStateOf } from "../test-run/past-state.js";
import type { TestRunState } from "../test-run/test-run-state.js";
import type { VisitRecord } from "../test-run/visit-record.js";
import { pastTestRuns } from "./past-test-runs.js";
import { readTestLine } from "./read-test-line.js";
import { SNAPSHOT_FOLDER } from "./test-run-snapshot.js";
import { readRunSummary, readTimeline } from "./test-run-timeline.js";
import { readVisitInputs, readVisitRecord, visitFolderOf } from "./test-run-visit-files.js";

export async function readPastRun(collectionDir: string, folder: string): Promise<TestRunState | undefined> {
  const known = (await pastTestRuns(collectionDir)).some((listing) => listing.folder === folder);

  return known ? stateIn(folder) : undefined;
}

async function stateIn(folder: string): Promise<TestRunState> {
  const summary = await readRunSummary(folder);
  const [timeline, { records, needs }, line] = await Promise.all([
    readTimeline(folder),
    visitFilesIn(folder),
    readTestLine(join(folder, SNAPSHOT_FOLDER), summary.line).catch(() => undefined),
  ]);

  return pastStateOf(folder, summary, timeline, { records, needs, line });
}

async function visitFilesIn(folder: string): Promise<{ records: Record<string, VisitRecord>; needs: Record<string, Record<string, string>> }> {
  const ids = await visitIdsIn(folder);
  const [records, inputs] = await Promise.all([recordsOf(folder, ids), Promise.all(ids.map((id) => readVisitInputs(folder, id)))]);

  return {
    records: Object.fromEntries(records.map((record) => [record.id, record])),
    needs: Object.fromEntries(ids.map((id, index) => [id, inputs[index]])),
  };
}

export async function visitRecordsIn(folder: string): Promise<VisitRecord[]> {
  return recordsOf(folder, await visitIdsIn(folder));
}

function visitIdsIn(folder: string): Promise<string[]> {
  return readdir(join(folder, "visits")).catch(() => []);
}

async function recordsOf(folder: string, ids: string[]): Promise<VisitRecord[]> {
  const records = await Promise.all(ids.map((id) => readVisitRecord(visitFolderOf(folder, id))));

  return records.filter((record) => record !== null);
}
