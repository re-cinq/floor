import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const PACK_HASH_LENGTH = 12;

/** Where the cell checkouts of one collection live, outside the collection. */
export function cellsRootOf(collectionDir: string): string {
  const pack = createHash("sha256").update(realpathSync(collectionDir)).digest("hex").slice(0, PACK_HASH_LENGTH);

  return join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "floor-studio", "cells", pack);
}
