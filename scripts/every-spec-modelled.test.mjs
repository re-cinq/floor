import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(join(ROOT, file), "utf8");

describe("a spec without a model", () => {
  it("is refused by spec-proof.json, with no spec left out", () => {
    assert.deepEqual(JSON.parse(read("spec-proof.json")), { specs: "specs", imports: [], everySpecModelled: true });
  });

  it("is looked for by check-specs.sh in the folder specs", () => {
    assert.match(read("scripts/check-specs.sh"), /^npx spec-proof index --check specs$/m);
  });

  it("is looked for in CI, by the job that checks the models", () => {
    assert.match(read(".github/workflows/ci.yml"), /- name: Check the models\n +run: npm run specs:check\n/);
  });
});
