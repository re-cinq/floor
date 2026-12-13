import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

const onEast = (repo: string) => ({
  id: "alpha",
  line: "flow",
  station: "work",
  runs_on: { floor: "prod", cluster: "east" },
  subject: { repo, checks: [] },
  tasks: [{ id: "t-1", start_sha: "abc1234", needs: { ticket: { value: "t" } } }],
  arms: [{ model: "m" }],
  replicates: 1,
  parallel: 1,
  budget_usd: 0,
  judge: { model: "m" },
});

const scratches: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function withFloors(floors: unknown): void {
  const config = mkdtempSync(join(tmpdir(), "floor-validate-"));

  scratches.push(config);
  mkdirSync(join(config, "floor-studio"));
  writeFileSync(join(config, "floor-studio", "floors.json"), JSON.stringify(floors));
  vi.stubEnv("XDG_CONFIG_HOME", config);
}

async function allProblemsOf(repo: string): Promise<string[]> {
  const frame = await answerFrame(JSON.stringify({ id: "v1", type: "experiment.validate", experiment: onEast(repo) }), IDLE_CONTEXT);

  return (frame as { result: { problems: string[] } }).result.problems;
}

async function problemsOf(repo: string): Promise<string[]> {
  const problems = await allProblemsOf(repo);

  return problems.filter((problem) => /floors\.json|local path/.test(problem));
}

describe("experiment.validate of an experiment that runs on a cluster", () => {
  it("answers a floor that is not in floors.json, and no commit check for a URL", async () => {
    withFloors([{ name: "other", url: "http://127.0.0.1:1", token_env: "T" }]);

    expect(await problemsOf("https://example.com/sample-repo.git")).toEqual(["floor prod is not in floors.json"]);
  });

  it("answers a local path repository", async () => {
    withFloors([{ name: "prod", url: "http://127.0.0.1:1", token_env: "T" }]);

    expect(await problemsOf("~/src/sample-repo")).toContain("~/src/sample-repo is a local path: a cluster needs a repository it can clone");
  });

  it("answers no problem for a known floor and a git@ repository", async () => {
    withFloors([{ name: "prod", url: "http://127.0.0.1:1", token_env: "T" }]);

    expect(await problemsOf("git@example.com:a/b.git")).toEqual([]);
  });

  it("answers no floor for a floors.json that is not a list", async () => {
    withFloors({ prod: 1 });

    expect(await problemsOf("ssh://example.com/a.git")).toEqual(["floor prod is not in floors.json"]);
  });

  it("does not hold the judge to the CLIs on this machine's PATH", async () => {
    withFloors([{ name: "prod", url: "http://127.0.0.1:1", token_env: "T" }]);
    vi.stubEnv("PATH", "");

    expect(await allProblemsOf("https://example.com/a.git")).toEqual([]);
  });
});
