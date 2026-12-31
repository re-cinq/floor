// The words the models and the replays share about blobs and visits, and what a store holds of a blob said as facts.
import { BYTES_PER_MIB, blobHashOf } from "@re-cinq/floor-assembly-lines";
import type { Deps } from "../../apps/api/src/deps.js";

const BOUND_MIB = 64;
const BOUND_BYTES = BOUND_MIB * BYTES_PER_MIB;

export const BYTES = {
  guide: Buffer.from("the guide"),
  report: Buffer.from("the report"),
  dump: Buffer.alloc(BOUND_BYTES + 1),
  plan: Buffer.from("the edited plan"),
  stray: Buffer.from("bytes nothing names"),
};

export type BytesName = keyof typeof BYTES;

export const HASHES = Object.fromEntries(Object.entries(BYTES).map(([name, bytes]) => [name, blobHashOf(bytes)])) as Record<BytesName, string>;

export const TYPES: Record<string, string> = { pdf: "application/pdf", text: "text/plain" };

export type ModelRun = "one" | "two";
export type ModelVisit = { stationRun: [ModelRun, string, number] };
export type ModelCaller = "service" | { blobVisitToken: ModelVisit };

export async function heldFacts(deps: Deps, names: BytesName[]) {
  const held = await Promise.all(names.map(async (name) => ({ name, blob: await deps.blobs.get(HASHES[name]) })));
  const stored = held.flatMap(({ name, blob }) => (blob ? [{ name, blob }] : []));

  return {
    blobStored: stored.map(({ name }) => name),
    blobHolds: stored.map(({ name, blob }) => [name, blob.bytes.equals(BYTES[name]) ? name : "other bytes"]),
    blobTyped: stored.map(({ name, blob }) => [name, typeNamed(blob.contentType)]),
  };
}

function typeNamed(contentType: string | null): string {
  return Object.keys(TYPES).find((name) => contentType?.startsWith(TYPES[name]!)) ?? String(contentType);
}
