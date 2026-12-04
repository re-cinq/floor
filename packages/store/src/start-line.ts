// Which version of a line a run starts on, and whether what that version ships is still there. Both answered before a run exists, so a start that cannot work is refused rather than written down.
import type { Pool } from "pg";
import type { Item, LineBody, LineNode } from "./types.js";
import type { DefinitionRow, DefinitionCatalog } from "./definitions.js";
import { enforce, isTerminalNode, requireNode } from "@re-cinq/floor-assembly-lines";
import { deriveSubjectKey, foldLineFiles } from "./resolve.js";
import type { StartRunInput } from "./run-shapes.js";
import { enforceStartArgs } from "./start-args.js";
import { blobHashesExist } from "./sql.js";

export interface PreparedStart {
  input: StartRunInput;
  lineHash: string;
  entry: LineNode;
  subjectKey: string | null;
}

/** Refuses a start whose line ships a blob that is not kept: each store asks its own blob keeper. */
export type FilesCheck = (files: Record<string, string>) => Promise<void>;

/** Everything a start is refused for before a run exists, whatever holds the runs. */
export async function prepareStart(definitions: DefinitionCatalog, input: StartRunInput, checkFiles: FilesCheck): Promise<PreparedStart> {
  const line = await lineToStart(definitions, input);

  enforceStartArgs(line.body.args, input);
  const entry = requireNode(line.body, input.entry ?? line.body.entry);

  enforce(entry.id === line.body.entry || !isTerminalNode(line.body, entry.id), `line "${input.lineId}": node "${entry.id}" ends a run, so a run cannot start there`);

  if (line.body.files && Object.keys(line.body.files).length > 0) await checkFiles(line.body.files);
  const startItems: Record<string, Item> = foldLineFiles(line.body.files, input.startItems);

  return { input: { ...input, startItems }, lineHash: line.hash, entry, subjectKey: deriveSubjectKey(line.body, startItems) };
}

export interface LineWanted {
  lineId: string;
  /** Absent: the latest version, which is what almost every start wants. */
  lineHash?: string;
}

export async function lineToStart(definitions: DefinitionCatalog, wanted: LineWanted): Promise<DefinitionRow<LineBody>> {
  if (wanted.lineHash === undefined) {
    const latest = await definitions.latest<LineBody>("line", wanted.lineId);

    enforce(latest, `no line named "${wanted.lineId}"`);

    return latest;
  }

  const pinned = await definitions.byHash<LineBody>("line", wanted.lineId, wanted.lineHash);

  enforce(pinned, `"${wanted.lineHash}" is not a version of line "${wanted.lineId}"`);
  // Archiving retires a line, and naming a version by hand must not walk around that.
  enforce(!pinned.archivedAt, `line "${wanted.lineId}" is archived`);

  return pinned;
}

export async function enforceFilesExist(pool: Pool, files: Record<string, string>): Promise<void> {
  enforceFilesHeld(files, await blobHashesExist(pool, Object.values(files)));
}

export function enforceFilesHeld(files: Record<string, string>, held: Set<string>): void {
  for (const [name, hash] of Object.entries(files)) {
    enforce(held.has(hash), `file "${name}" names blob "${hash}", which does not exist`);
  }
}
