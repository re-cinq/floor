// The timeline file of a local test run: one JSON entry per line, only ever appended to.
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { RunSummary } from "../test-run/run-summary.js";
import type { TimelineEntry } from "../test-run/timeline.js";
import { parseJsonText } from "./parse-json-text.js";
import { jsonFileText } from "./test-run-folder.js";

export const TIMELINE_FILE = "timeline.jsonl";
export const RUN_FILE = "run.json";

export function appendTimeline(runFolder: string, entry: TimelineEntry): Promise<void> {
  return appendFile(join(runFolder, TIMELINE_FILE), `${JSON.stringify(entry)}\n`);
}

export function writeRunSummary(runFolder: string, summary: RunSummary): Promise<void> {
  return writeFile(join(runFolder, RUN_FILE), jsonFileText(summary));
}

export async function readRunSummary(runFolder: string): Promise<RunSummary> {
  return JSON.parse(await readFile(join(runFolder, RUN_FILE), "utf8")) as RunSummary;
}

export async function readTimeline(runFolder: string): Promise<TimelineEntry[]> {
  const lines = (await readFile(join(runFolder, TIMELINE_FILE), "utf8")).split("\n").filter(Boolean);

  return lines.map((line) => parseJsonText<TimelineEntry>(line)).filter((entry) => entry !== null);
}
