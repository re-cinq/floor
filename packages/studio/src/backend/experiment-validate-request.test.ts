import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

const experiment = (changes: Record<string, unknown>) => ({
  id: "alpha",
  line: "flow",
  station: "work",
  runs_on: "local",
  subject: { repo: "/nonexistent-repo", checks: [] },
  tasks: [],
  arms: [],
  replicates: 1,
  parallel: 1,
  budget_usd: 0,
  judge: { model: "m" },
  ...changes,
});

const binDir = mkdtempSync(join(tmpdir(), "validate-bin-"));

writeFileSync(join(binDir, "claude"), "#!/bin/sh\n");
chmodSync(join(binDir, "claude"), 0o755);
afterAll(() => rmSync(binDir, { recursive: true, force: true }));

const validate = async (body: Record<string, unknown>) => {
  const frame = await answerFrame(JSON.stringify({ id: "v1", type: "experiment.validate", experiment: body }), { ...IDLE_CONTEXT, runEnv: { PATH: binDir } });

  return frame as { type: string; result?: { problems: string[] } };
};

describe("experiment.validate", () => {
  it("answers the problems of an experiment against the open collection", async () => {
    expect((await validate(experiment({ replicates: 0 }))).result?.problems).toContain("replicates must be at least 1");
  });

  it("answers no problems for an experiment that agrees with the collection", async () => {
    expect((await validate(experiment({ arms: [{ model: "m" }] }))).result).toEqual({ problems: [] });
  });

  it("answers a problem for a file that is not an experiment", async () => {
    const answered = await validate({ id: "alpha" });

    expect(answered.result?.problems).not.toEqual([]);
  });

  it("answers an experiment-rooted problem for an experiment body with the unknown key colour", async () => {
    expect((await validate(experiment({ colour: "red" }))).result?.problems).toEqual(['experiment: Unrecognized key: "colour"']);
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#judge-availability
  it("names a judge whose CLI is not on the PATH, with the reason models.list gives", async () => {
    expect((await validate(experiment({ arms: [{ model: "m" }], judge: { model: "gpt-6" } }))).result?.problems).toEqual(["the judge gpt-6 cannot run here: codex is not on the PATH"]);
  });

  it("names a judge Studio cannot run", async () => {
    expect((await validate(experiment({ arms: [{ model: "m" }], judge: { model: "opencode-x" } }))).result?.problems).toEqual(["the judge opencode-x cannot run here: Studio cannot run opencode models"]);
  });
});
