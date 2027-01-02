import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, "needs-replays.mjs");

const answered = (files) => spawnSync("node", [SCRIPT], { encoding: "utf8", input: files.map((file) => `${file}\n`).join("") });

describe("needs-replays.mjs", () => {
  for (const [name, files, answer] of [
    ["answers false when docs/a.md and README.md change", ["docs/a.md", "README.md"], "false\n"],
    ["answers false when website/src/x.ts changes", ["website/src/x.ts"], "false\n"],
    ["answers false when packages/store/README.md changes", ["packages/store/README.md"], "false\n"],
    ["answers false when apps/studio/README.md changes", ["apps/studio/README.md"], "false\n"],
    ["answers false when AGENTS.md changes", ["AGENTS.md"], "false\n"],
    ["answers true when packages/store/src/prompt.md changes", ["packages/store/src/prompt.md"], "true\n"],
    ["answers false when replay/README.md changes", ["replay/README.md"], "false\n"],
    ["answers true when docs/a.md and packages/store/src/blobs.ts change", ["docs/a.md", "packages/store/src/blobs.ts"], "true\n"],
    ["answers true when specs/runs/spec.md changes", ["specs/runs/spec.md"], "true\n"],
    ["answers true when .github/workflows/ci.yml changes", [".github/workflows/ci.yml"], "true\n"],
    ["answers true when package-lock.json changes", ["package-lock.json"], "true\n"],
    ["answers true when examples/code/hello/README.md changes", ["examples/code/hello/README.md"], "true\n"],
    ["answers true when docsify/a.ts changes", ["docsify/a.ts"], "true\n"],
    ["answers true when no file changes", [], "true\n"],
  ]) {
    it(name, () => {
      assert.equal(answered(files).stdout, answer);
    });
  }
});

const workflow = (file) => readFileSync(join(HERE, "../.github/workflows", file), "utf8");

describe("ci.yml", () => {
  for (const [name, text] of [
    ["fetches the two commits that the comparison reads", /\n {2}workspaces:\n(?: {4}.*\n| *\n)*? {10}fetch-depth: 2\n/],
    ["replays on a push and asks needs-replays.mjs on a pull request", /needed=true\n +if \[ "\$\{GITHUB_EVENT_NAME\}" = pull_request \]; then\n +needed="\$\(git diff --name-only --no-renames HEAD\^1 HEAD \| node scripts\/needs-replays\.mjs\)"\n +fi\n/],
    ["hands the answer to the other jobs", /\n {6}replays: \$\{\{ steps\.replays\.outputs\.needed \}\}\n/],
    ["runs the model replays only when the answer is true", /\n {2}replays:\n {4}name: .*\n {4}needs: workspaces\n {4}if: needs\.workspaces\.outputs\.replays == 'true'\n/],
    ["starts on a push to main and when another workflow calls it", /\non:\n(?: {2}.*\n)*? {2}push:\n {4}branches: \[main\]\n(?: {2}.*\n)*? {2}workflow_call:\n/],
  ]) {
    it(name, () => {
      assert.match(workflow("ci.yml"), text);
    });
  }
});

describe("replays-on-postgres.yml", () => {
  it("runs at 02:41 on Mondays", () => {
    assert.deepEqual(workflow("replays-on-postgres.yml").match(/cron: .*/g), ["cron: '41 2 * * 1'"]);
  });
});

describe("publish.yml", () => {
  for (const [name, text] of [
    ["starts on a v* tag", /\non:\n {2}push:\n {4}tags: \["v\*"\]\n/],
    ["calls ci.yml on the tagged commit before a release", /\n {2}verify:\n {4}needs: release-tag\n {4}uses: \.\/\.github\/workflows\/ci\.yml\n/],
  ]) {
    it(name, () => {
      assert.match(workflow("publish.yml"), text);
    });
  }
});
