import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { acceptanceRunOf } from "./acceptance-run.js";

const scratches: string[] = [];

function scratch(): string {
  const folder = mkdtempSync(join(tmpdir(), "acceptance-run-"));

  scratches.push(folder);

  return folder;
}

afterEach(() => {
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("acceptanceRunOf", () => {
  it("passes each file, spaces and quotes included, as one argument", async () => {
    const folder = scratch();
    const dump = join(folder, "dump.cjs");

    writeFileSync(dump, "console.log(JSON.stringify(process.argv.slice(2)));");
    const files = ["a b.cjs", "it's.cjs"];
    const run = await acceptanceRunOf({ command: `"${process.execPath}" "${dump}" {files}`, files, folder, env: process.env });

    expect(run).toEqual({ passed: true, timedOut: false, tail: `${JSON.stringify(files)}\n` });
  });

  it("is not passed when the command fails, and keeps only the last characters of its output", async () => {
    const run = await acceptanceRunOf({ command: "printf 'HEAD%5000s' TAIL_END; exit 1", files: [], folder: scratch(), env: process.env });

    expect({ passed: run.passed, length: run.tail.length, end: run.tail.slice(-8) }).toEqual({ passed: false, length: 4000, end: "TAIL_END" });
  });

  it("is timed out and not passed when the command outlives its limit", async () => {
    const run = await acceptanceRunOf({ command: "sleep 5", files: [], folder: scratch(), env: process.env, timeoutMs: 100 });

    expect(run).toMatchObject({ passed: false, timedOut: true });
  });
});
