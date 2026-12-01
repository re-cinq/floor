// Reads a past test run's state back from its folder: run.json, timeline.jsonl, visits/*/visit.json and the definitions/ snapshot.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pastStateOf } from "../test-run/past-state.js";
import type { RunSummary } from "../test-run/run-summary.js";
import type { TestRunState } from "../test-run/test-run-state.js";
import type { TimelineEntry } from "../test-run/timeline.js";
import type { VisitRecord } from "../test-run/visit-record.js";
import { parseJsonText } from "./parse-json-text.js";
import { pastTestRuns } from "./past-test-runs.js";
import { readTestLine } from "./read-test-line.js";
import { SNAPSHOT_FOLDER } from "./test-run-snapshot.js";
import { RUN_FILE, TIMELINE_FILE } from "./test-run-timeline.js";
import { visitFolderOf } from "./test-run-visit-files.js";

export async function readPastRun(collectionDir: string, folder: string): Promise<TestRunState | undefined> {
  const known = (await pastTestRuns(collectionDir)).some((listing) => listing.folder === folder);

  return known ? stateIn(folder) : undefined;
}

async function stateIn(folder: string): Promise<TestRunState> {
  const summary = JSON.parse(await readFile(join(folder, RUN_FILE), "utf8")) as RunSummary;
  const [timeline, records, line] = await Promise.all([
    timelineEntriesIn(folder),
    visitRecordsIn(folder),
    readTestLine(join(folder, SNAPSHOT_FOLDER), summary.line).catch(() => undefined),
  ]);

  return pastStateOf(folder, summary, timeline, { records, line });
}

async function timelineEntriesIn(folder: string): Promise<TimelineEntry[]> {
  const lines = (await readFile(join(folder, TIMELINE_FILE), "utf8")).split("\n").filter(Boolean);

  return lines.map((line) => parseJsonText<TimelineEntry>(line)).filter((entry) => entry !== null);
}

async function visitRecordsIn(folder: string): Promise<Record<string, VisitRecord>> {
  const ids = await readdir(join(folder, "visits")).catch(() => []);
  const found = await Promise.all(ids.map((id) => visitRecordIn(visitFolderOf(folder, id))));

  return Object.fromEntries(found.filter((record) => record !== null).map((record) => [record.id, record]));
}

async function visitRecordIn(visitFolder: string): Promise<VisitRecord | null> {
  const text = await readFile(join(visitFolder, "visit.json"), "utf8").catch(() => undefined);

  return text === undefined ? null : parseJsonText<VisitRecord>(text);
}
