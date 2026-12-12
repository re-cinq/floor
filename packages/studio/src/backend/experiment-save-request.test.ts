import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { experimentSaveHandler } from "./experiment-save-request.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

const stored = {
  id: "alpha",
  line: "flow",
  station: "work",
  runs_on: "local",
  subject: { repo: "/repo", checks: [] },
  tasks: [{ id: "t-1", start_sha: "abc", needs: { ticket: { value: "t-1" } } }],
  arms: [{ model: "sonnet" }],
  replicates: 1,
  parallel: 1,
  budget_usd: 5,
  judge: { model: "opus" },
};

function packWithAlpha(): string {
  const pack = mkdtempSync(join(tmpdir(), "experiment-save-"));

  mkdirSync(join(pack, "experiments", "alpha"), { recursive: true });
  writeFileSync(join(pack, "experiments", "alpha", "experiment.json"), JSON.stringify(stored));

  return pack;
}

describe("experiment.save", () => {
  it("saves alpha's edited station to its experiment.json and keeps the folder id", async () => {
    const collectionDir = packWithAlpha();

    const answer = await experimentSaveHandler.handle(
      { ...IDLE_CONTEXT, collectionDir },
      { id: "r1", type: "experiment.save", experiment_id: "alpha", experiment: { ...stored, station: "other", id: "ignored" } },
    );
    const written = JSON.parse(readFileSync(join(collectionDir, "experiments", "alpha", "experiment.json"), "utf8"));

    expect({ answer, written }).toEqual({ answer: { saved: "alpha" }, written: { ...stored, station: "other", id: "alpha" } });
  });

  it("refuses to save alpha with replicates \"two\", naming the field, and leaves experiment.json as it was", async () => {
    const collectionDir = packWithAlpha();
    const file = join(collectionDir, "experiments", "alpha", "experiment.json");
    const before = readFileSync(file, "utf8");

    const refusal = await experimentSaveHandler
      .handle(
        { ...IDLE_CONTEXT, collectionDir },
        { id: "r1", type: "experiment.save", experiment_id: "alpha", experiment: { ...stored, replicates: "two" } },
      )
      .then(() => "not refused", (error: Error) => error.message);
    const after = readFileSync(file, "utf8");

    expect({ refusal, unchanged: before === after }).toEqual({
      refusal: "replicates: Invalid input: expected number, received string",
      unchanged: true,
    });
  });
});
