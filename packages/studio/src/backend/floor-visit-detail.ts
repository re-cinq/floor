// The detail the visit inspector shows of one visit of a run on the real floor.
import { posix } from "node:path";
import { selectEdge, enforce } from "@re-cinq/floor-assembly-lines";
import type { NeedSpec } from "@re-cinq/floor-contracts";
import { createFloorClient, serviceToken, type FloorClient, type VisitView } from "@re-cinq/floor-client";
import type { GivenNeed, RunLine, VisitDetail } from "../protocol.js";
import { answerActionsOf } from "../test-run/stand-in-actions.js";
import { stationAt, walkGraphOfLine, type TestLine } from "../test-run/test-line.js";
import { noVisitMessage } from "../test-run/test-run-state.js";
import { fileHeadOf, givenOf, transcriptOf, TRANSCRIPT_LIMIT, visitDetailOf, type FileHead } from "../test-run/visit-detail.js";

type Transcript = { lines: RunLine[]; cut: boolean };

export async function readFloorVisitDetail(floor: { url: string; token: string }, asked: { runId: string; visitId: string; line: TestLine }): Promise<VisitDetail> {
  const client = createFloorClient({ url: floor.url, token: serviceToken(floor.token) });
  const visit = await client.stationRuns.get(asked.visitId);

  enforce(visit && visit.runId === asked.runId, noVisitMessage(asked.visitId));
  const [given, transcript] = await Promise.all([readGiven(client, visit, asked.line), readTranscript(client, visit.id)]);

  return visitDetailOf({ visit: visit.id, given, answerActions: answerActionsOf(asked.line, visit.nodeId), next: nextOf(visit, asked.line), transcript });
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

async function readTranscript(client: FloorClient, visitId: string): Promise<Transcript | undefined> {
  const turns = await readTurns(client, visitId);

  return turns.length === 0 ? undefined : transcriptOf(turns.join("\n"));
}

async function readTurns(client: FloorClient, visitId: string): Promise<string[]> {
  const turns: string[] = [];

  for (let since: number | null = 0; since !== null && joinedBytesOf(turns) <= TRANSCRIPT_LIMIT; ) {
    const page = await client.stationRuns.records(visitId, { kind: "turn", since });

    turns.push(...page.items.map(({ body }) => JSON.stringify(body)));
    since = page.nextCursor;
  }

  return turns;
}

function joinedBytesOf(turns: readonly string[]): number {
  return Buffer.byteLength(turns.join("\n"));
}
