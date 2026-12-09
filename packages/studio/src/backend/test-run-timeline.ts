// The timeline file of a local test run, one JSON entry per line, and its run.json summary; past runs on disk are read from them.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { RunSummary } from "../test-run/run-summary.js";
import type { TimelineEntry } from "../test-run/timeline.js";
import { parseJsonText } from "./parse-json-text.js";

export const TIMELINE_FILE = "timeline.jsonl";
export const RUN_FILE = "run.json";

export async function readRunSummary(runFolder: string): Promise<RunSummary> {
  return JSON.parse(await readFile(join(runFolder, RUN_FILE), "utf8")) as RunSummary;
}

export async function readTimeline(runFolder: string): Promise<TimelineEntry[]> {
  const lines = (await readFile(join(runFolder, TIMELINE_FILE), "utf8")).split("\n").filter(Boolean);

  return lines.map((line) => parseJsonText<TimelineEntry>(line)).filter((entry) => entry !== null);
}
