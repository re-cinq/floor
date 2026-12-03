import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MAX_BLOB_BYTES, blobHashOf, enforce } from "@re-cinq/floor-assembly-lines";
import type { BlobRef } from "@re-cinq/floor-contracts";

export interface BlobStore {
  store(bytes: Buffer, contentType: string): Promise<BlobRef>;
  storedPathOf(hash: string): string | undefined;
  read(hash: string): Promise<{ bytes: Buffer; contentType: string } | undefined>;
}

const BLOB_HASH_PATTERN = /^sha256-[0-9a-f]{64}$/;

export function createBlobStore(folder: string, maxBytes = MAX_BLOB_BYTES): BlobStore {
  const bytesPath = (hash: string): string => join(folder, hash);
  const storedPathOf = (hash: string): string | undefined => (BLOB_HASH_PATTERN.test(hash) && existsSync(bytesPath(hash)) ? bytesPath(hash) : undefined);
  const typePath = (hash: string): string => join(folder, `${hash}.type`);

  return {
    storedPathOf,
    async store(bytes, contentType) {
      enforce(bytes.length <= maxBytes, `blob of ${bytes.length} bytes exceeds the ${maxBytes}-byte cap`);
      const hash = blobHashOf(bytes);

      if (!existsSync(bytesPath(hash))) {
        await writeFile(typePath(hash), contentType);
        await writeFile(bytesPath(hash), bytes);
      }

      return { hash, size: bytes.length };
    },
    async read(hash) {
      const storedPath = storedPathOf(hash);
      if (!storedPath) return undefined;

      return { bytes: await readFile(storedPath), contentType: await readFile(typePath(hash), "utf8") };
    },
  };
}
