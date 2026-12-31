// The body cap and per-kind grouping every record trail applies before appending, so a trail only says where the records go.

import { enforce } from "@re-cinq/floor-assembly-lines";
import type { RecordInput, RecordKind, StationRunRecord } from "./records.js";

const BYTES_PER_KIB = 1024;
const MAX_RECORD_BODY_KIB = 64;
export const MAX_RECORD_BODY_BYTES = MAX_RECORD_BODY_KIB * BYTES_PER_KIB;

export function fitsRecord(body: unknown): boolean {
  return bodySize(body) <= MAX_RECORD_BODY_BYTES;
}

export function enforceBodySize(body: unknown): void {
  const size = bodySize(body);

  enforce(size <= MAX_RECORD_BODY_BYTES, `record body of ${size} bytes exceeds the ${MAX_RECORD_BODY_BYTES}-byte cap`);
}

/** A batch with an oversized record is refused, after its sound llm_call records are written: what a model call cost is never dropped. */
export async function appendWithinCaps(records: RecordInput[], write: (batch: RecordInput[]) => Promise<StationRunRecord[]>): Promise<StationRunRecord[]> {
  const allFit = records.every((record) => fitsRecord(record.body));
  const written = await write(allFit ? records : records.filter((record) => record.kind === "llm_call" && fitsRecord(record.body)));

  for (const record of records) enforceBodySize(record.body);

  return written;
}

function bodySize(body: unknown): number {
  return Buffer.byteLength(JSON.stringify(body));
}

export function groupByKind(records: RecordInput[]): Map<RecordKind, RecordInput[]> {
  const groups = new Map<RecordKind, RecordInput[]>();

  for (const record of records) {
    const group = groups.get(record.kind) ?? [];

    group.push(record);
    groups.set(record.kind, group);
  }

  return groups;
}
