// Content-addressed bytes in memory, for runs with no database: it mirrors BlobsStore in blobs.ts and changes with it.

import { CappedBlobStorage, type BlobToSave } from "./blob-caps.js";
import type { Blob, BlobStorage } from "./blobs.js";

export interface MemoryBlobState {
  blobs: Map<string, Blob>;
}

export function createMemoryBlobState(): MemoryBlobState {
  return { blobs: new Map() };
}

export interface MemoryBlobStorageDeps {
  state: MemoryBlobState;
  now: () => Date;
}

export class MemoryBlobStorage extends CappedBlobStorage implements BlobStorage {
  constructor(private readonly deps: MemoryBlobStorageDeps) {
    super();
  }

  protected async save({ hash, bytes, size, contentType }: BlobToSave): Promise<void> {
    if (!this.deps.state.blobs.has(hash)) {
      this.deps.state.blobs.set(hash, { hash, bytes: Buffer.from(bytes), size, contentType, createdAt: this.deps.now() });
    }
  }

  async get(hash: string): Promise<Blob | null> {
    const blob = this.deps.state.blobs.get(hash);

    return blob ? { ...blob, bytes: Buffer.from(blob.bytes), createdAt: new Date(blob.createdAt) } : null;
  }

  async reapUnreferenced(): Promise<string[]> {
    throw new Error("MemoryBlobStorage.reapUnreferenced: waits for the in-memory run store, which knows which blobs are named");
  }
}
