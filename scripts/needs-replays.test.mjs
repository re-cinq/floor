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

  it("is asked by ci.yml with the files of the pull request, renamed ones under both names", () => {
    const workflow = readFileSync(join(HERE, "../.github/workflows/ci.yml"), "utf8");

    assert.match(workflow, /git diff --name-only --no-renames HEAD\^1 HEAD \| node scripts\/needs-replays\.mjs/);
  });
});
