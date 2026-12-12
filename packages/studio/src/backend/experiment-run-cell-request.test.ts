import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { experimentRunCellHandler } from "./experiment-run-cell-request.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

function packWithTicketFile(file: string): string {
  const pack = mkdtempSync(join(tmpdir(), "experiment-run-cell-"));
  const repo = mkdtempSync(join(tmpdir(), "experiment-run-cell-repo-"));

  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "--allow-empty", "-m", "init"], { cwd: repo });
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();

  mkdirSync(join(pack, "experiments", "alpha"), { recursive: true });
  writeFileSync(
    join(pack, "experiments", "alpha", "experiment.json"),
    JSON.stringify({
      id: "alpha",
      line: "flow",
      station: "work",
      runs_on: "local",
      subject: { repo, checks: [] },
      tasks: [{ id: "t-1", start_sha: sha, needs: { ticket: { file } } }],
      arms: [{ model: "sonnet" }],
      replicates: 1,
      parallel: 1,
      budget_usd: 10,
      judge: { model: "opus" },
    }),
  );

  return pack;
}

describe("experiment.run_cell", () => {
  it("refuses a need file that leaves the experiment folder, and makes no checkout", async () => {
    const collectionDir = packWithTicketFile("../secret.md");
    const cache = mkdtempSync(join(tmpdir(), "experiment-run-cell-cache-"));
    const previous = process.env.XDG_CACHE_HOME;

    process.env.XDG_CACHE_HOME = cache;
    const refusal = await experimentRunCellHandler
      .handle({ ...IDLE_CONTEXT, collectionDir }, { id: "r1", type: "experiment.run_cell", experiment_id: "alpha", task: "t-1", arm: "sonnet", replicate: 1, permission: "acceptEdits" })
      .then(() => "not refused", (error: Error) => error.message);

    if (previous === undefined) delete process.env.XDG_CACHE_HOME;
    else process.env.XDG_CACHE_HOME = previous;
    expect({ refusal, cacheUsed: existsSync(join(cache, "floor-studio")) }).toEqual({ refusal: "task t-1 need ticket leaves the experiment folder", cacheUsed: false });
  });
});
