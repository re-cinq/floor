// The records of one posted batch, read one by one (docs/assembly_run_storage.md, "Cost rows are never dropped").
import { fitsRecord, type RecordInput } from "@floor/store";
import { recordSchema } from "@re-cinq/floor-pipeline/wire-schemas";
import { namesBlob } from "../engine/oversized-record.js";

export interface RecordBatch {
  sound: RecordInput[];
  errors: string[];
}

export function readBatch(posted: unknown[]): RecordBatch {
  const read = posted.map(readRecord);

  return { sound: read.flatMap((one) => one.sound), errors: read.flatMap((one) => one.errors) };
}

function readRecord(posted: unknown, place: number): RecordBatch {
  const parsed = recordSchema.safeParse(posted);

  if (!parsed.success) {
    const { issues } = parsed.error;

    return refused(issues.map((issue) => `${["records", place, ...issue.path].join(".")}: ${issue.message}`));
  }

  const fault = faultOf(parsed.data.body);

  return fault ? refused([`records.${place}.body: ${fault}`]) : { sound: [parsed.data], errors: [] };
}

function refused(errors: string[]): RecordBatch {
  return { sound: [], errors };
}

function faultOf(body: unknown): string | null {
  if (body === undefined) return "a record needs a body";
  if (namesBlob(body)) return "a record body cannot have a storedRef: it is the sink's own to write";

  return fitsRecord(body) ? null : "the body is over the 64 KiB record cap";
}
