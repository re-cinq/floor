// The files a person supplies for a stand-in visit: picked ones must exist on disk before the report is accepted.
import { statSync } from "node:fs";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { homeExpanded } from "./expand-home.js";
import { enforceAbsolute } from "./test-run-folder.js";
import { isBlobHash } from "../test-run/blob-hash.js";
import type { SuppliedFile } from "../test-run/stand-in-report.js";

export function homeExpandedFiles(files: Readonly<Record<string, SuppliedFile>>): Record<string, SuppliedFile> {
  const expanded = Object.entries(files).map(([name, file]): [string, SuppliedFile] => [name, "picked" in file ? { picked: homeExpanded(file.picked) } : file]);

  return Object.fromEntries(expanded);
}

export function enforcePickedFilesOnDisk(files: Readonly<Record<string, SuppliedFile>>): void {
  for (const [name, file] of Object.entries(files)) {
    if (!("picked" in file)) continue;

    const { picked } = file;

    if (isBlobHash(picked)) continue;

    enforceAbsolute(picked, `${name}: the picked file`);
    const stats = statSync(picked, { throwIfNoEntry: false });

    enforce(stats !== undefined, `${name}: the picked file ${picked} is not on disk`);
    enforce(stats.isFile(), `${name}: the picked file ${picked} is not a file`);
  }
}

export function enforceNeedFilesOnDisk(files: Readonly<Record<string, string>>): void {
  for (const [name, path] of Object.entries(files)) {
    if (isBlobHash(path)) continue;

    enforce(statSync(path, { throwIfNoEntry: false })?.isFile(), `${name}: the file ${path} is not on disk`);
  }
}
