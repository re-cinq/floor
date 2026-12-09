// The detail the visit inspector shows of one visit of a run on the real floor.
import { stat } from "node:fs/promises";
import { join, posix, sep } from "node:path";
import { selectEdge, enforce, needPathOf } from "@re-cinq/floor-assembly-lines";
import type { NeedSpec } from "@re-cinq/floor-contracts";
import type { FloorClient, VisitView } from "@re-cinq/floor-client";
import { floorClientOf } from "./floor-client.js";
import { isBlobHash } from "../test-run/blob-hash.js";
import type { GivenNeed, ProducedFile, RunLine, VisitDetail } from "../protocol.js";
import { answerActionsOf } from "../test-run/stand-in-actions.js";
import { stationAt, walkGraphOfLine, type TestLine } from "../test-run/test-line.js";
import { noVisitMessage } from "../test-run/test-run-state.js";
import { fileHeadOf, givenOf, transcriptOf, TRANSCRIPT_LIMIT, visitDetailOf, type FileHead } from "../test-run/visit-detail.js";

type Transcript = { lines: RunLine[]; cut: boolean };

export async function readFloorVisitDetail(floor: { url: string; token: string }, asked: { runId: string; visitId: string; line: TestLine; runFolder?: string }): Promise<VisitDetail> {
  const client = floorClientOf(floor);
  const visit = await client.stationRuns.get(asked.visitId);

  enforce(visit && visit.runId === asked.runId, noVisitMessage(asked.visitId));
  const [given, { transcript, lastTurnSeq }, prompt, produced] = await Promise.all([readGiven(client, visit, asked.line), readTranscript(client, visit.id), readPrompt(client, visit.id), readProduced(client, visit, asked.line, asked.runFolder)]);

  return { ...visitDetailOf({ visit: visit.id, given, answerActions: answerActionsOf(asked.line, visit.nodeId), next: nextOf(visit, asked.line), prompt, transcript }), ...(stationAt(asked.line, visit.nodeId).station.kind === "agent" && { lastTurnSeq }), ...(produced.length > 0 && { produced }) };
}

async function readProduced(client: FloorClient, visit: VisitView, line: TestLine, runFolder?: string): Promise<ProducedFile[]> {
  const hashes = Object.entries(visit.report?.produced ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string" && isBlobHash(entry[1]));
  const heads = await Promise.all(hashes.map(([name, hash]) => readHead(client, name, hash)));
  const shown = givenOf(Object.fromEntries(hashes), hashes.map(([name]) => ({ name, kind: "file" as const })), Object.fromEntries(heads.flat()));
  const { produces } = stationAt(line, visit.nodeId).station;
  const visitFolder = runFolder && join(runFolder, visit.id);

  return Promise.all(shown.map(async ({ name, ref, text, size, cut, binary, unreadable, missing }) => {
    const path = await onDiskPathOf(visitFolder, produces.find((declared) => declared.name === name));

    return { name, ref, text, size, cut, binary, unreadable, found: !missing, path };
  }));
}

async function onDiskPathOf(visitFolder: string | undefined, declared: NeedSpec | undefined): Promise<string | undefined> {
  const path = visitFolder && declared && join(visitFolder, needPathOf(declared));

  return path?.startsWith(visitFolder + sep) && await isFile(path) ? path : undefined;
}

async function isFile(path: string): Promise<boolean> {
  return (await stat(path).catch(() => undefined))?.isFile() === true;
}

async function readGiven(client: FloorClient, visit: VisitView, line: TestLine): Promise<GivenNeed[]> {
  const declared = stationAt(line, visit.nodeId).station.needs;
  const fileNames = new Set(declared.filter(({ kind }) => kind === "file").map(({ name }) => name));
  const needs = needsInDeclaredOrder(visit.brief.needs, declared).map(([name, ref]): [string, string] => [name, fileNames.has(name) ? posix.basename(ref) : ref]);
  const heads = await Promise.all(needs.filter(([name]) => fileNames.has(name)).map(([name, hash]) => readHead(client, name, hash)));

  return givenOf(Object.fromEntries(needs), declared, Object.fromEntries(heads.flat()));
}

function needsInDeclaredOrder(briefNeeds: Readonly<Record<string, string>>, declared: readonly NeedSpec[]): [string, string][] {
  const position = (name: string): number => {
    const index = declared.findIndex((need) => need.name === name);

    return index === -1 ? declared.length : index;
  };

  return Object.entries(briefNeeds).sort(([first], [second]) => position(first) - position(second));
}

async function readHead(client: FloorClient, name: string, hash: string): Promise<[string, FileHead][]> {
  const stored = await client.blobs.get(hash);

  return stored === null ? [] : [[name, fileHeadOf(stored.bytes)]];
}

function nextOf({ report, nodeId }: VisitView, line: TestLine): string | undefined {
  return report ? selectEdge(walkGraphOfLine(line), nodeId, report.outcome)?.to : undefined;
}

async function readTranscript(client: FloorClient, visitId: string): Promise<{ transcript: Transcript | undefined; lastTurnSeq: number }> {
  const [{ turns, lastTurnSeq }, resultLine] = await Promise.all([readTurns(client, visitId), readResultLine(client, visitId)]);
  const lines = resultLine === undefined ? turns : [...turns, resultLine];

  return { transcript: lines.length === 0 ? undefined : transcriptOf(lines.join("\n")), lastTurnSeq };
}

async function readTurns(client: FloorClient, visitId: string): Promise<{ turns: string[]; lastTurnSeq: number }> {
  const turns: string[] = [];
  let lastTurnSeq = 0;

  for (let since: number | null = 0; since !== null && joinedBytesOf(turns) <= TRANSCRIPT_LIMIT; ) {
    const page = await client.stationRuns.records(visitId, { kind: "turn", since });

    const { items: records } = page;

    turns.push(...records.map(({ body }) => JSON.stringify(body)));
    lastTurnSeq = records.at(-1)?.seq ?? lastTurnSeq;
    since = page.nextCursor;
  }

  return { turns, lastTurnSeq };
}

async function readPrompt(client: FloorClient, visitId: string): Promise<FileHead | undefined> {
  const logs = await readAllBodies(client, visitId, "log");
  const prompts = logs.filter((body): body is { kind: "prompt"; text: string; cut?: boolean } => (body as { kind?: unknown } | null)?.kind === "prompt");
  const newest = prompts.at(-1);

  return newest && { ...fileHeadOf(Buffer.from(newest.text)), cut: newest.cut };
}

interface ResultNote {
  text?: string;
  failed?: boolean;
  turns?: number;
  durationMs?: number;
  costUsd?: number;
}

async function readResultLine(client: FloorClient, visitId: string): Promise<string | undefined> {
  const note = (await readAllBodies(client, visitId, "llm_call")).at(-1) as ResultNote | undefined;

  if (!note) return undefined;
  const { text, failed, turns, durationMs, costUsd } = note;

  return JSON.stringify({ type: "result", result: text, is_error: failed, num_turns: turns, duration_ms: durationMs, total_cost_usd: costUsd });
}

async function readAllBodies(client: FloorClient, visitId: string, kind: "log" | "llm_call"): Promise<unknown[]> {
  const bodies: unknown[] = [];

  for (let since: number | null = 0; since !== null; ) {
    const page = await client.stationRuns.records(visitId, { kind, since });

    bodies.push(...page.items.map(({ body }) => body));
    since = page.nextCursor;
  }

  return bodies;
}

function joinedBytesOf(turns: readonly string[]): number {
  return Buffer.byteLength(turns.join("\n"));
}
