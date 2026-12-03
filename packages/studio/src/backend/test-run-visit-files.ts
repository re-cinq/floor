// The files of one visit in a local test run's folder: visits/<id>/visit.json, inputs.json, prompt.md and transcript.jsonl.
import { mkdir, open, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { RunLine } from "../run/run-process.js";
import type { BagEntry } from "../test-run/test-run-state.js";
import { GIVEN_TEXT_LIMIT, givenOf, transcriptOf, type FileHead, type UnreadableHead } from "../test-run/visit-detail.js";
import type { GivenNeed } from "../protocol.js";
import type { VisitRecord } from "../test-run/visit-record.js";
import { parseJsonText } from "./parse-json-text.js";
import { jsonFileText } from "./test-run-folder.js";

const VISIT_FILE = "visit.json";
const INPUTS_FILE = "inputs.json";
const PROMPT_FILE = "prompt.md";
const TRANSCRIPT_FILE = "transcript.jsonl";

export function visitFolderOf(runFolder: string, visitId: string): string {
  return join(runFolder, "visits", visitId);
}

export function outputsFolderOf(runFolder: string, visitId: string): string {
  return join(visitFolderOf(runFolder, visitId), "outputs");
}

export function writeVisitRecord(runFolder: string, record: VisitRecord): Promise<void> {
  return writeVisitFile(runFolder, record.id, VISIT_FILE, jsonFileText(record));
}

export function writeVisitInputs(runFolder: string, visitId: string, needs: Readonly<Record<string, string>>): Promise<void> {
  return writeVisitFile(runFolder, visitId, INPUTS_FILE, jsonFileText(needs));
}

export async function readVisitInputs(runFolder: string, visitId: string): Promise<Record<string, string>> {
  const text = await readFile(join(visitFolderOf(runFolder, visitId), INPUTS_FILE), "utf8").catch(() => undefined);

  return (text === undefined ? null : parseJsonText<Record<string, string>>(text)) ?? {};
}

export async function readVisitGiven(runFolder: string, visitId: string, bag: readonly BagEntry[]): Promise<GivenNeed[]> {
  const needs = await readVisitInputs(runFolder, visitId);
  const fileNeeds = Object.entries(needs).filter(([name]) => bag.find((entry) => entry.name === name)?.kind === "file");
  const heads = await Promise.all(fileNeeds.map(([, path]) => readGivenHead(path)));
  const present = fileNeeds.flatMap(([name], index) => (heads[index] === undefined ? [] : [[name, heads[index]]]));

  return givenOf(needs, bag, Object.fromEntries(present));
}

export async function readVisitNext(runFolder: string, visitId: string): Promise<string | undefined> {
  return (await readVisitRecord(visitFolderOf(runFolder, visitId)))?.next;
}

export async function readVisitRecord(visitFolder: string): Promise<VisitRecord | null> {
  const text = await readFile(join(visitFolder, VISIT_FILE), "utf8").catch(() => undefined);

  return text === undefined ? null : parseJsonText<VisitRecord>(text);
}

export function readVisitPrompt(runFolder: string, visitId: string): Promise<FileHead | undefined> {
  return readFileHeadIfPresent(join(visitFolderOf(runFolder, visitId), PROMPT_FILE));
}

export async function readVisitTranscript(runFolder: string, visitId: string): Promise<{ lines: RunLine[]; cut: boolean } | undefined> {
  const path = join(visitFolderOf(runFolder, visitId), TRANSCRIPT_FILE);
  const fileText = await ifPresent(path, readFile(path, "utf8"));

  return fileText === undefined ? undefined : transcriptOf(fileText);
}

export function writeVisitPrompt(runFolder: string, visitId: string, prompt: string): Promise<void> {
  return writeVisitFile(runFolder, visitId, PROMPT_FILE, prompt);
}

export function writeVisitTranscript(runFolder: string, visitId: string, lines: readonly RunLine[]): Promise<void> {
  return writeVisitFile(runFolder, visitId, TRANSCRIPT_FILE, lines.map(({ text }) => `${text}\n`).join(""));
}

async function writeVisitFile(runFolder: string, visitId: string, fileName: string, content: string): Promise<void> {
  const visitFolder = visitFolderOf(runFolder, visitId);

  await mkdir(visitFolder, { recursive: true });
  await writeFile(join(visitFolder, fileName), content);
}

function readGivenHead(path: string): Promise<FileHead | UnreadableHead | undefined> {
  return readFileHead(path).catch((error: NodeJS.ErrnoException) => (error.code === "ENOENT" ? undefined : { unreadable: error.message }));
}

function readFileHeadIfPresent(path: string): Promise<FileHead | undefined> {
  return ifPresent(path, readFileHead(path));
}

async function ifPresent<Content>(path: string, reading: Promise<Content>): Promise<Content | undefined> {
  return reading.catch((error: NodeJS.ErrnoException) => {
    enforce(error.code === "ENOENT", `cannot read ${path}: ${error.message}`);

    return undefined;
  });
}

async function readFileHead(path: string): Promise<FileHead> {
  const file = await open(path);

  try {
    const { size } = await file.stat();
    const buffer = Buffer.alloc(GIVEN_TEXT_LIMIT);
    const { bytesRead } = await file.read(buffer, 0, GIVEN_TEXT_LIMIT, 0);
    const head = buffer.subarray(0, bytesRead);

    return { text: head.toString("utf8"), size, binary: head.includes(0) };
  } finally {
    await file.close();
  }
}
