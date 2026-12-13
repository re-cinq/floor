import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isRunning } from "../experiment-acceptance.fixtures.js";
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

    expect(run).toEqual({ passed: true, timedOut: false, tail: JSON.stringify(files) });
  });

  it("is not passed when the command fails, and keeps only the last characters of its output", async () => {
    const run = await acceptanceRunOf({ command: "printf 'HEAD%5000s' TAIL_END; exit 1", files: [], folder: scratch(), env: process.env });

    expect({ passed: run.passed, length: run.tail.length, end: run.tail.slice(-8) }).toEqual({ passed: false, length: 4000, end: "TAIL_END" });
  });

  it("is timed out and not passed when the command outlives its limit", async () => {
    const run = await acceptanceRunOf({ command: "sleep 5", files: [], folder: scratch(), env: process.env, timeoutMs: 100 });

    expect(run).toMatchObject({ passed: false, timedOut: true });
  });

  it("keeps what the command wrote to stdout and stderr in the order it wrote it", async () => {
    const run = await acceptanceRunOf({ command: "echo one; sleep 0.1; echo two >&2; sleep 0.1; echo three", files: [], folder: scratch(), env: process.env });

    expect(run).toEqual({ passed: true, timedOut: false, tail: "one\ntwo\nthree" });
  });

  it.each([
    ["sleeps in a child process", "sleep 30 & echo $! > pid; wait"],
    ["ignores SIGTERM", "trap '' TERM; echo $$ > pid; sleep 30; sleep 30"],
  ])("ends at its limit a command that %s, and leaves nothing running", async (...[, command]) => {
    const folder = scratch();
    const run = await acceptanceRunOf({ command, files: [], folder, env: process.env, timeoutMs: 300, graceMs: 100 });
    const pid = Number(readFileSync(join(folder, "pid"), "utf8"));

    await vi.waitUntil(() => !isRunning(pid));

    expect(run).toMatchObject({ passed: false, timedOut: true });
  });

  it("gives a command 15 minutes when no limit is named", async () => {
    const timers = vi.spyOn(globalThis, "setTimeout");

    await acceptanceRunOf({ command: "true", files: [], folder: scratch(), env: process.env });

    expect(timers).toHaveBeenCalledWith(expect.any(Function), 15 * 60 * 1000);
    timers.mockRestore();
  });
});
