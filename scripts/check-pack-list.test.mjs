import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const CHECK = join(dirname(fileURLToPath(import.meta.url)), "check-pack-list.mjs");

function packageWith(manifest, files) {
  const directory = mkdtempSync(join(tmpdir(), "pack-list-"));
  writeFileSync(join(directory, "package.json"), JSON.stringify({ name: "@re-cinq/floor-demo", version: "0.0.0", files: ["dist"], ...manifest }));

  const filler = "x";
  const entries = files.flatMap((file) => (typeof file === "string" ? [[file, filler]] : Object.entries(file)));

  for (const [file, content] of [["README.md", filler], ["LICENSE", filler], ...entries]) {
    mkdirSync(dirname(join(directory, file)), { recursive: true });
    writeFileSync(join(directory, file), content);
  }

  return directory;
}

const checked = (directory) => spawnSync("node", [CHECK, directory], { encoding: "utf8" });

describe("check-pack-list.mjs", () => {
  it("passes a package with no dist/index.js whose ./backend export and bin are packed", () => {
    const directory = packageWith({ exports: { "./backend": { types: "./dist/backend/index.d.ts", default: "./dist/backend/index.js" } }, bin: { demo: "dist/cli.js" } }, ["dist/backend/index.js", "dist/backend/index.d.ts", "dist/cli.js"]);

    assert.equal(checked(directory).status, 0);
  });

  it("passes a package whose ./theme.css export is a plain string target that is packed", () => {
    const directory = packageWith({ exports: { "./theme.css": "./dist/theme.css" } }, ["dist/theme.css"]);

    assert.deepEqual([checked(directory).status, checked(directory).stderr.trim()], [0, ""]);
  });

  it("names dist/backend/index.js as missing when the ./backend export is not packed", () => {
    const directory = packageWith({ exports: { "./backend": { types: "./dist/backend/index.d.ts", default: "./dist/backend/index.js" } } }, ["dist/backend/index.d.ts"]);

    assert.deepEqual([checked(directory).status, checked(directory).stderr.trim()], [1, "@re-cinq/floor-demo: dist/backend/index.js is missing"]);
  });

  for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
    it(`names @floor/agent-runner when ${field} depends on the private package`, () => {
      const directory = packageWith({ [field]: { "@floor/agent-runner": "*" } }, []);

      assert.deepEqual([checked(directory).status, checked(directory).stderr.trim()], [1, "@re-cinq/floor-demo: depends on @floor/agent-runner, which is private"]);
    });
  }

  it("names dist/index.js and @floor/agent-runner when the js imports the private package", () => {
    const directory = packageWith({}, [{ "dist/index.js": 'import { run } from "@floor/agent-runner";\n' }]);

    assert.deepEqual([checked(directory).status, checked(directory).stderr.trim()], [1, "@re-cinq/floor-demo: dist/index.js imports @floor/agent-runner, which is private"]);
  });

  it("names dist/index.js and @floor/agent-runner when the js re-exports a subpath of the private package", () => {
    const directory = packageWith({}, [{ "dist/index.js": 'export * from "@floor/agent-runner/testing";\n' }]);

    assert.deepEqual([checked(directory).status, checked(directory).stderr.trim()], [1, "@re-cinq/floor-demo: dist/index.js imports @floor/agent-runner, which is private"]);
  });

  it("names dist/index.d.ts and @floor/agent-runner when the declaration imports the private package", () => {
    const directory = packageWith({}, [{ "dist/index.d.ts": 'import type { Runner } from "@floor/agent-runner";\n' }]);

    assert.deepEqual([checked(directory).status, checked(directory).stderr.trim()], [1, "@re-cinq/floor-demo: dist/index.d.ts imports @floor/agent-runner, which is private"]);
  });

  it("names dist/index.d.ts and @floor/agent-runner when the declaration uses an inline import type of the private package", () => {
    const directory = packageWith({}, [{ "dist/index.d.ts": 'export declare const runner: import("@floor/agent-runner").Runner;\n' }]);

    assert.deepEqual([checked(directory).status, checked(directory).stderr.trim()], [1, "@re-cinq/floor-demo: dist/index.d.ts imports @floor/agent-runner, which is private"]);
  });

  it("names dist/index.js and @floor/agent-runner when the js dynamically imports a subpath of the private package", () => {
    const directory = packageWith({}, [{ "dist/index.js": 'const runner = await import("@floor/agent-runner/testing");\n' }]);

    assert.deepEqual([checked(directory).status, checked(directory).stderr.trim()], [1, "@re-cinq/floor-demo: dist/index.js imports @floor/agent-runner, which is private"]);
  });

  for (const [form, source] of [
    ["requires", 'const runner = require("@floor/agent-runner");\n'],
    ["imports bare", 'import "@floor/agent-runner";\n'],
  ]) {
    it(`names dist/index.js and @floor/agent-runner when the js ${form} the private package`, () => {
      const directory = packageWith({}, [{ "dist/index.js": source }]);

      assert.deepEqual([checked(directory).status, checked(directory).stderr.trim()], [1, "@re-cinq/floor-demo: dist/index.js imports @floor/agent-runner, which is private"]);
    });
  }

  for (const [file, source] of [
    ["dist/index.mjs", 'import { run } from "@floor/agent-runner";\n'],
    ["dist/index.cjs", 'const runner = require("@floor/agent-runner");\n'],
    ["dist/index.d.mts", 'import type { Runner } from "@floor/agent-runner";\n'],
    ["dist/index.d.cts", 'import type { Runner } from "@floor/agent-runner";\n'],
  ]) {
    it(`names ${file} and @floor/agent-runner when it imports the private package`, () => {
      const directory = packageWith({}, [{ [file]: source }]);

      assert.deepEqual([checked(directory).status, checked(directory).stderr.trim()], [1, `@re-cinq/floor-demo: ${file} imports @floor/agent-runner, which is private`]);
    });
  }

  it("passes when only devDependencies names @floor/agent-runner", () => {
    const directory = packageWith({ devDependencies: { "@floor/agent-runner": "*" } }, []);

    assert.deepEqual([checked(directory).status, checked(directory).stderr.trim()], [0, ""]);
  });

  it("passes when the js imports the public @re-cinq/floor-contracts", () => {
    const directory = packageWith({}, [{ "dist/index.js": 'import { schema } from "@re-cinq/floor-contracts";\n' }]);

    assert.deepEqual([checked(directory).status, checked(directory).stderr.trim()], [0, ""]);
  });
});
