// The service token of a collection's test floor, kept in its studio folder so a worker's token survives a restart.
import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseJsonText } from "./parse-json-text.js";
import { storeFolderIn } from "./store-folder.js";
import { jsonFileText } from "./test-run-folder.js";

const TOKEN_BYTES = 32;

export async function testFloorToken(collectionDir: string): Promise<string> {
  const store = await storeFolderIn(collectionDir);
  const tokenFile = join(store, "test-floor.json");
  const stored = parseJsonText<{ token?: unknown }>(await readFile(tokenFile, "utf8").catch(() => ""));

  if (typeof stored?.token === "string" && stored.token) return stored.token;

  const token = randomBytes(TOKEN_BYTES).toString("hex");

  await writeFile(tokenFile, jsonFileText({ token }));

  return token;
}
