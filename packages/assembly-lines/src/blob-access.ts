// Who may read a blob by its hash: the content address of bytes, the size cap on one, and whether a brief gave one.
import { createHash } from "node:crypto";
import type { BriefNeed } from "@re-cinq/floor-contracts";

const BYTES_PER_KIB = 1024;
const KIB_PER_MIB = 1024;

export const BYTES_PER_MIB = KIB_PER_MIB * BYTES_PER_KIB;
const MAX_BLOB_MIB = 64;

export const MAX_BLOB_BYTES = MAX_BLOB_MIB * BYTES_PER_MIB;

export function blobHashOf(bytes: Buffer): string {
  return `sha256-${createHash("sha256").update(bytes).digest("hex")}`;
}

// A file need names a blob by the url the visit fetches it from.
export function wasGivenBlob(hash: string, givenNeeds: BriefNeed[]): boolean {
  return givenNeeds.some((need) => need.kind === "file" && need.url.endsWith(`/blobs/${hash}`));
}
