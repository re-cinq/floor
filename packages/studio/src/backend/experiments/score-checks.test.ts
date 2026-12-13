import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { scoreChecks, storedChecksOf } from "./score-checks.js";

const folders = new Set<string>();

afterEach(() => {
  folders.forEach((folder) => rmSync(folder, { recursive: true, force: true }));
  folders.clear();
});

function scratch(): string {
  const folder = mkdtempSync(join(tmpdir(), "score-checks-"));

  folders.add(folder);

  return folder;
}

describe("scoreChecks", () => {
  it("runs the checks in order on a copy, writes checks.json and removes the copy", async () => {
    const checkout = scratch();
    const folder = scratch();
    const copy = `${checkout}.checks`;

    writeFileSync(join(checkout, "keep.txt"), "keep");

    const score = await scoreChecks({
      checkout,
      copy,
      folder,
      env: process.env,
      checks: [
        { name: "ok", command: "sleep 0.05; test -f keep.txt" },
        { name: "bad", command: "echo oops; rm keep.txt; exit 1" },
      ],
    });

    expect({
      score,
      stored: JSON.parse(readFileSync(join(folder, "checks.json"), "utf8")) as unknown,
      kept: readFileSync(join(checkout, "keep.txt"), "utf8"),
      copyRemoved: !existsSync(copy),
    }).toEqual({
      score: {
        checks: [
          { name: "ok", passed: true, timed_out: false, exit_code: 0, tail: "", wall_ms: expect.any(Number) },
          { name: "bad", passed: false, timed_out: false, exit_code: 1, tail: "oops", wall_ms: expect.any(Number) },
        ],
      },
      stored: score,
      kept: "keep",
      copyRemoved: true,
    });
  });

  it("refuses a checkout that is not there: it throws, writes no checks.json and leaves no copy", async () => {
    const checkout = join(scratch(), "gone");
    const folder = scratch();
    const copy = `${checkout}.checks`;

    const refusal = await scoreChecks({ checkout, copy, folder, env: process.env, checks: [{ name: "ok", command: "true" }] }).then(
      () => "scored",
      (cause: Error) => cause.message,
    );

    expect({ refusal, checksWritten: existsSync(join(folder, "checks.json")), copyLeft: existsSync(copy) }).toEqual({
      refusal: expect.stringContaining("ENOENT"),
      checksWritten: false,
      copyLeft: false,
    });
  });
});

describe("storedChecksOf", () => {
  it("omits checks when checks.json holds a scorer error", () => {
    const folder = scratch();

    writeFileSync(join(folder, "checks.json"), JSON.stringify({ error: "copy failed" }));

    expect(storedChecksOf(folder)).toEqual({});
  });
});
