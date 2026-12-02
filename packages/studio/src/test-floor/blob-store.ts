import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MAX_BLOB_BYTES, blobHashOf, enforce } from "@re-cinq/floor-assembly-lines";
import type { BlobRef } from "@re-cinq/floor-contracts";

export interface BlobStore {
  store(bytes: Buffer, contentType: string): Promise<BlobRef>;
  read(hash: string): Promise<{ bytes: Buffer; contentType: string } | undefined>;
}

const BLOB_HASH_PATTERN = /^sha256-[0-9a-f]{64}$/;

export function createBlobStore(folder: string, maxBytes = MAX_BLOB_BYTES): BlobStore {
  const bytesPath = (hash: string): string => join(folder, hash);
  const typePath = (hash: string): string => join(folder, `${hash}.type`);

  return {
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
      if (!BLOB_HASH_PATTERN.test(hash)) return undefined;
      if (!existsSync(bytesPath(hash))) return undefined;

      return { bytes: await readFile(bytesPath(hash)), contentType: await readFile(typePath(hash), "utf8") };
    },
  };
}
