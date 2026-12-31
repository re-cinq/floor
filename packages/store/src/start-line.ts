// Which version of a line a run starts on, and whether what that version ships is still there. Both answered before a run exists, so a start that cannot work is refused rather than written down.
import type { Pool } from "pg";
import type { Item, LineBody, LineNode } from "./types.js";
import type { DefinitionRow, DefinitionCatalog } from "./definitions.js";
import { enforce, isTerminalNode, requireNode } from "@re-cinq/floor-assembly-lines";
import { canonicalItems, repoLineId } from "./repo-name.js";
import { deriveSubjectKey, foldLineFiles } from "./resolve.js";
import type { StartRunInput } from "./run-shapes.js";
import { enforceStartArgs } from "./start-args.js";
import { blobHashesExist } from "./sql.js";

export interface PreparedStart {
  input: StartRunInput;
  lineHash: string;
  line: LineBody;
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

<<<<<<< HEAD
  if (line.body.files && Object.keys(line.body.files).length > 0) await checkFiles(line.body.files);
  const startItems: Record<string, Item> = canonicalItems(foldLineFiles(line.body.files, input.startItems));
=======
  const shippedFiles = Object.entries(line.body.files ?? {}).filter(([name]) => !Object.hasOwn(input.startItems, name));

  if (shippedFiles.length > 0) await checkFiles(Object.fromEntries(shippedFiles));
  const startItems: Record<string, Item> = foldLineFiles(line.body.files, input.startItems);
>>>>>>> origin/main

  return { input: { ...input, startItems }, lineHash: line.hash, line: line.body, entry, subjectKey: deriveSubjectKey(line.body, startItems) };
}

export function enforceStartableByHand(line: LineBody, nodeId: string): void {
  enforce(!isTerminalNode(line, nodeId), `node "${nodeId}" ends a run, so it cannot be started by hand`);
}

export interface LineWanted {
  lineId: string;
  /** Absent: the latest version, which is what almost every start wants. */
  lineHash?: string;
  /** The repository the run is for: its own version of the line is the latest when it has one. */
  repo?: string | null;
}

export async function lineToStart(definitions: DefinitionCatalog, wanted: LineWanted): Promise<DefinitionRow<LineBody>> {
  const scopedId = wanted.repo ? repoLineId(wanted.lineId, wanted.repo) : null;

  return wanted.lineHash === undefined ? latestLineToStart(definitions, wanted.lineId, scopedId) : pinnedLineToStart(definitions, wanted.lineId, scopedId, wanted.lineHash);
}

async function latestLineToStart(definitions: DefinitionCatalog, lineId: string, scopedId: string | null): Promise<DefinitionRow<LineBody>> {
  const floorWide = await definitions.latest<LineBody>("line", lineId);

  // A repository's version replaces a line that exists: with the floor-wide line archived there is nothing to replace.
  enforce(floorWide, `no line named "${lineId}"`);
  const own = scopedId === null ? null : await definitions.latest<LineBody>("repo_line", scopedId);

  return own ?? floorWide;
}

async function pinnedLineToStart(definitions: DefinitionCatalog, lineId: string, scopedId: string | null, lineHash: string): Promise<DefinitionRow<LineBody>> {
  const own = scopedId === null ? null : await definitions.byHash<LineBody>("repo_line", scopedId, lineHash);
  const found = [await definitions.byHash<LineBody>("line", lineId, lineHash), own].filter((version) => version !== null);
  const pinned = found.find((version) => !version.archivedAt) ?? found[0];

  enforce(pinned, `"${lineHash}" is not a version of line "${lineId}"`);
  // A live floor-wide version would have been picked over the repository's, so only then is the line itself still to be asked about.
  enforce(pinned !== own || (await definitions.latest("line", lineId)), `no line named "${lineId}"`);
  // Archiving retires a line, and naming a version by hand must not walk around that.
  enforce(!pinned.archivedAt, `line "${lineId}" is archived`);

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
