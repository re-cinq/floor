import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { IDLE_CONTEXT } from "./requests.fixtures.js";
import { answerFrame } from "./requests.js";

const binDir = mkdtempSync(join(tmpdir(), "judge-validate-bin-"));

writeFileSync(join(binDir, "claude"), "#!/bin/sh\n");
chmodSync(join(binDir, "claude"), 0o755);
afterAll(() => rmSync(binDir, { recursive: true, force: true }));

const validate = async (judge: { model: string }) => {
  const experiment = { id: "alpha", line: "flow", station: "work", runs_on: "local", subject: { repo: "/nonexistent-repo", checks: [] }, tasks: [], arms: [{ model: "m" }], replicates: 1, parallel: 1, budget_usd: 0, judge };
  const frame = await answerFrame(JSON.stringify({ id: "v1", type: "experiment.validate", experiment }), { ...IDLE_CONTEXT, runEnv: { PATH: binDir } });

  return (frame as { result?: { problems: string[] } }).result?.problems;
};

describe("experiment.validate judge", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#judge-availability
  it("names a judge whose CLI is not on the PATH, with the reason models.list gives", async () => {
    expect(await validate({ model: "gpt-6" })).toEqual(["the judge gpt-6 cannot run here: codex is not on the PATH"]);
  });

  it("names a judge Studio cannot run", async () => {
    expect(await validate({ model: "opencode-x" })).toEqual(["the judge opencode-x cannot run here: Studio cannot run opencode models"]);
  });

  it("accepts a judge that can run", async () => {
    expect(await validate({ model: "m" })).toEqual([]);
  });
});
