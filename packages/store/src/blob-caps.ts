// The size caps and content type every blob store applies before saving, so a store only says where the bytes go.

import { BYTES_PER_MIB, MAX_BLOB_BYTES, blobHashOf, enforce } from "@re-cinq/floor-assembly-lines";

const MAX_ARCHIVE_MIB = 256;
export const MAX_ARCHIVE_BYTES = MAX_ARCHIVE_MIB * BYTES_PER_MIB;
export { MAX_BLOB_BYTES };

export type BlobReceipt = { hash: string; size: number };

export interface BlobToSave {
  hash: string;
  bytes: Buffer;
  size: number;
  contentType: string | null;
}

/** Rejects over the size cap rather than truncating. */
export function blobToSave(bytes: Buffer, contentType?: string): BlobToSave {
  enforce(bytes.length <= MAX_BLOB_BYTES, `blob of ${bytes.length} bytes exceeds the ${MAX_BLOB_BYTES}-byte cap`);

  return { hash: blobHashOf(bytes), bytes, size: bytes.length, contentType: contentType ?? null };
}

/** A conversation archive: a blob like any other, under its own, larger cap. */
export function archiveToSave(bytes: Buffer): BlobToSave {
  enforce(bytes.length <= MAX_ARCHIVE_BYTES, `archive of ${bytes.length} bytes exceeds the ${MAX_ARCHIVE_BYTES}-byte cap`);

  return { hash: blobHashOf(bytes), bytes, size: bytes.length, contentType: "application/gzip" };
}

/** The write side of a BlobStorage: caps and content type decided here, saving left to the backend. */
export abstract class CappedBlobStorage {
  protected abstract save(blob: BlobToSave): Promise<void>;
  /** Saves the bytes and records that the visit uploaded them; either may already be held. */
  protected abstract saveForVisit(visitId: string, blob: BlobToSave): Promise<void>;

  /** Idempotent on content: the same bytes always hash the same, so a repeated write is a no-op. */
  async put(bytes: Buffer, contentType?: string): Promise<BlobReceipt> {
    return this.saveAndReceipt(blobToSave(bytes, contentType));
  }

  async putForVisit(visitId: string, bytes: Buffer, contentType?: string): Promise<BlobReceipt> {
    const blob = blobToSave(bytes, contentType);
    await this.saveForVisit(visitId, blob);

    return receiptOf(blob);
  }

  async putArchive(bytes: Buffer): Promise<BlobReceipt> {
    return this.saveAndReceipt(archiveToSave(bytes));
  }

  private async saveAndReceipt(blob: BlobToSave): Promise<BlobReceipt> {
    await this.save(blob);

    return receiptOf(blob);
  }
}

function receiptOf({ hash, size }: BlobToSave): BlobReceipt {
  return { hash, size };
}
