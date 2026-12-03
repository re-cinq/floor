import { mkdtemp, rm } from "node:fs/promises";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { testFloorToken } from "./test-floor-token.js";

const storedTokenFile = (collectionDir: string): string => join(collectionDir, ".floor-studio", "test-floor.json");

const readStoredTokenFile = (collectionDir: string): unknown =>
  JSON.parse(readFileSync(storedTokenFile(collectionDir), "utf8")) as unknown;

describe("testFloorToken", () => {
  let dir = "";

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "test-floor-token-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("writes a new token to .floor-studio/test-floor.json on the first call and answers it", async () => {
    const token = await testFloorToken(dir);

    expect({
      token,
      file: readStoredTokenFile(dir),
    }).toEqual({ token: expect.stringMatching(/^[0-9a-f]{64}$/), file: { token } });
  });

  it("answers the token test-floor.json already holds on a later call", async () => {
    const storedToken = "ab".repeat(32);
    mkdirSync(join(dir, ".floor-studio"));
    writeFileSync(storedTokenFile(dir), JSON.stringify({ token: storedToken }));

    const token = await testFloorToken(dir);

    expect({ token, file: readStoredTokenFile(dir) }).toEqual({ token: storedToken, file: { token: storedToken } });
  });

  it.each([
    { label: "no token", text: "{}" },
    { label: "a number token", text: '{"token":5}' },
    { label: "an empty token", text: '{"token":""}' },
    { label: "null", text: "null" },
    { label: "text that is not JSON", text: "not json" },
  ])("writes a fresh token when test-floor.json holds $label", async ({ text }) => {
    mkdirSync(join(dir, ".floor-studio"));
    writeFileSync(storedTokenFile(dir), text);

    const token = await testFloorToken(dir);

    expect({ token, file: readStoredTokenFile(dir) }).toEqual({
      token: expect.stringMatching(/^[0-9a-f]{64}$/),
      file: { token },
    });
  });

  it("rejects with EISDIR and keeps the folder when test-floor.json is a folder", async () => {
    mkdirSync(storedTokenFile(dir), { recursive: true });
    writeFileSync(join(storedTokenFile(dir), "keep.txt"), "kept");

    const failure = await testFloorToken(dir).catch((error: NodeJS.ErrnoException) => error);

    expect({ failure: (failure as NodeJS.ErrnoException).code, kept: readdirSync(storedTokenFile(dir)) }).toEqual({
      failure: "EISDIR",
      kept: ["keep.txt"],
    });
  });
});
