import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import { enforce, needPathOf } from "@re-cinq/floor-assembly-lines";
import type { CellProducedFile, CellResult, CollectionView, NodeProduce } from "../../protocol.js";

export const PRODUCED_TEXT_LIMIT = 200_000;

export interface CellProducedInput {
  produces: readonly NodeProduce[];
  cell: Pick<CellResult, "produced">;
  runFolder: string;
}

/** What the station of the line declares in `produces`. */
export function producesOf({ lines }: CollectionView, line: string, station: string): NodeProduce[] {
  const nodes = lines.flatMap((each) => (each.id === line ? each.nodes : []));

  return nodes.flatMap((node) => (node.id === station ? node.produces : []));
}

/** The files the station declares in `produces`, as the agent left them in the run folder; a path that leaves the folder is refused, and nothing outside is read. */
export function producedFilesOf({ produces, cell, runFolder }: CellProducedInput): CellProducedFile[] {
  const written = new Set(cell.produced.flatMap(({ name, found }) => (found ? [name] : [])));
  const declared = produces.filter(({ kind }) => kind === "file");

  return declared.map((produce) => {
    const path = needPathOf(produce);
    const file = inside(runFolder, path);

    return producedFileOf(path, written.has(produce.name) ? sizeOf(file, runFolder) : undefined, file);
  });
}

function inside(runFolder: string, path: string): string {
  const file = resolve(runFolder, path);

  enforce(file.startsWith(runFolder + sep), `produced path "${path}" leaves the run folder`);

  return file;
}

function sizeOf(file: string, runFolder: string): number | undefined {
  if (!existsSync(file)) return undefined;
  enforce(realpathSync(file).startsWith(realpathSync(runFolder) + sep), `produced file "${file}" leaves the run folder`);
  const stats = statSync(file);

  return stats.isFile() ? stats.size : undefined;
}

function producedFileOf(path: string, size: number | undefined, file: string): CellProducedFile {
  if (size === undefined) return { path, found: false };
  if (size > PRODUCED_TEXT_LIMIT) return { path, found: true, size };
  const bytes = readFileSync(file);

  return bytes.includes(0) ? { path, found: true, size } : { path, found: true, size, text: bytes.toString("utf8") };
}
