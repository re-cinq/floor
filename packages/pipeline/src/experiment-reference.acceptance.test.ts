import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { experimentSchema, shaProblemsOf, validateExperiment } from "./experiment.js";

const UNKNOWN_SHA = "b".repeat(40);
const scratches: string[] = [];

afterEach(() => {
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function createGitRepo(): { repo: string; startSha: string } {
  const repo = mkdtempSync(join(tmpdir(), "exp-ref-repo-"));

  scratches.push(repo);
  execFileSync("git", ["-C", repo, "init", "-q"]);
  execFileSync("git", ["-C", repo, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "--allow-empty", "-m", "start"]);
  const startSha = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();

  return { repo, startSha };
}

function parseExperiment(repo: string, tasks: Record<string, unknown>[]) {
  return experimentSchema.parse({
    id: "alpha",
    line: "review-loop",
    station: "draft",
    runs_on: "local",
    subject: { repo, checks: [] },
    tasks,
    arms: [{ model: "claude-sonnet-5-5" }],
    replicates: 1,
    parallel: 1,
    budget_usd: 10,
    judge: { model: "claude-opus-5-5" },
  });
}

describe("experiment reference_sha and expected_outcome validation", () => {
  it("reports task <id> reference_sha <sha> is not in <repo> when reference_sha is missing from the subject repository", () => {
    const { repo, startSha } = createGitRepo();
    const experiment = parseExperiment(repo, [
      { id: "t-valid", start_sha: startSha, reference_sha: startSha, needs: {} },
      { id: "t-missing", start_sha: startSha, reference_sha: UNKNOWN_SHA, needs: {} },
    ]);

    expect(shaProblemsOf(experiment)).toEqual([`task t-missing reference_sha ${UNKNOWN_SHA} is not in ${repo}`]);
  });

  it("reports task <id> expects <outcome>, which station <station> does not report when expected_outcome is outside StationShape.outcomes", () => {
    const collection = {
      "review-loop": {
        draft: {
          kind: "agent" as const,
          outcomes: ["success", "failed"],
          needs: [
            { name: "ticket", optional: false },
            { name: "repo", optional: false },
          ],
        },
      },
    };
    const needs = { ticket: { file: "tasks/t-1.md" }, repo: { git: "subject" } };
    const { repo, startSha } = createGitRepo();
    const badExpected = parseExperiment(repo, [{ id: "t-1", start_sha: startSha, needs, expected_outcome: "changes_requested" }]);
    const goodExpected = parseExperiment(repo, [{ id: "t-1", start_sha: startSha, needs, expected_outcome: "success" }]);
    const noExpected = parseExperiment(repo, [{ id: "t-1", start_sha: startSha, needs }]);

    expect({
      bad: validateExperiment(badExpected, collection),
      good: validateExperiment(goodExpected, collection),
      none: validateExperiment(noExpected, collection),
    }).toEqual({
      bad: ["task t-1 expects changes_requested, which station draft does not report"],
      good: [],
      none: [],
    });
  });
});
