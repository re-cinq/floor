// Vitest globalSetup: give each run its own TMPDIR so temp folders made by tests are removed afterwards.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export default function setup() {
  const previousTmpdir = process.env.TMPDIR;
  const runFolder = mkdtempSync(join(tmpdir(), "floor-test-"));
  process.env.TMPDIR = runFolder;

  return () => {
    rmSync(runFolder, { recursive: true, force: true });
    restoreTmpdir(previousTmpdir);
  };
}

function restoreTmpdir(previous) {
  delete process.env.TMPDIR;
  if (previous === undefined) return;
  process.env.TMPDIR = previous;
}
