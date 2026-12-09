import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import setup from "./test-tmpdir.mjs";

describe("test-tmpdir setup", () => {
  let originalTmpdir;
  let sandbox;

  beforeEach(() => {
    originalTmpdir = process.env.TMPDIR;
    sandbox = mkdtempSync(join(tmpdir(), "test-tmpdir-sandbox-"));
  });

  afterEach(() => {
    delete process.env.TMPDIR;
    if (originalTmpdir !== undefined) process.env.TMPDIR = originalTmpdir;
    rmSync(sandbox, { recursive: true, force: true });
  });

  it("removes the created folder and deletes TMPDIR when it was unset", async () => {
    delete process.env.TMPDIR;

    const teardown = await setup();
    const created = process.env.TMPDIR;
    await teardown();

    assert.ok(!existsSync(created));
    assert.ok(!("TMPDIR" in process.env));
  });

  it("removes the created folder and restores the previous TMPDIR when it was set", async () => {
    process.env.TMPDIR = sandbox;

    const teardown = await setup();
    const created = process.env.TMPDIR;
    await teardown();

    assert.ok(!existsSync(created));
    assert.equal(process.env.TMPDIR, sandbox);
  });

  it("deletes a file written under os.tmpdir() once teardown ran", async () => {
    process.env.TMPDIR = sandbox;

    const teardown = await setup();
    const leftover = join(tmpdir(), "leftover.txt");
    writeFileSync(leftover, "left behind");
    await teardown();

    assert.ok(!existsSync(leftover));
  });

  it("points os.tmpdir() at a floor-test-* folder inside the previous tmpdir", async () => {
    process.env.TMPDIR = sandbox;

    const teardown = await setup();
    const created = tmpdir();
    await teardown();

    assert.match(basename(created), /^floor-test-/);
    assert.equal(resolve(created, ".."), resolve(sandbox));
  });
});
