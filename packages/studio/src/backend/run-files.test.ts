import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runFilesIn } from "./run-files.js";

const FIRST_RUN = "11111111-1111-4111-8111-111111111111";
const SECOND_RUN = "22222222-2222-4222-8222-222222222222";

describe("runFilesIn", () => {
  it("writes model and optional effort to runs/<run>.json and reads them back by UUID", async () => {
    const dir = mkdtempSync(join(tmpdir(), "floor-run-files-"));
    const { writeRun, readRun } = runFilesIn(dir);

    try {
      await writeRun(FIRST_RUN, { lines: [{ stream: "stdout", text: "ok" }], ended: { exitCode: 0 }, model: "claude-haiku-5-5", effort: "high" });
      await writeRun(SECOND_RUN, { lines: [], model: "claude-sonnet-5-5" });

      const rawSecond = JSON.parse(readFileSync(join(dir, ".floor-studio", "runs", `${SECOND_RUN}.json`), "utf8")) as Record<string, unknown>;

      expect({
        first: await readRun(FIRST_RUN),
        secondHasEffort: "effort" in rawSecond,
        invalidId: await readRun("../not-a-uuid"),
      }).toEqual({
        first: { lines: [{ stream: "stdout", text: "ok" }], ended: { exitCode: 0 }, model: "claude-haiku-5-5", effort: "high" },
        secondHasEffort: false,
        invalidId: undefined,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
