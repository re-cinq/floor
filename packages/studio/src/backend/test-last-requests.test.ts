import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { rememberLastTest } from "./last-tests.js";
import { answerFrame } from "./requests.js";
import { withPastRunSetup, type PastRunSetup } from "./past-run.fixtures.js";

afterEach(() => vi.unstubAllEnvs());

const lastFor = (line: string, { context }: Pick<PastRunSetup, "context">): ReturnType<typeof answerFrame> =>
  answerFrame(JSON.stringify({ id: "t2", type: "test.last", line }), context);

describe("test.last", () => {
  it("answers null for review-loop when nothing is remembered", async () => {
    await withPastRunSetup(async (setup) => {
      expect(await lastFor("review-loop", setup)).toEqual({ id: "t2", type: "result", result: null });
    });
  });

  it("answers null for review-loop when the remembered file is not json", async () => {
    await withPastRunSetup(async (setup) => {
      mkdirSync(join(setup.configFolder, "floor-studio"));
      writeFileSync(join(setup.configFolder, "floor-studio", "last-tests.json"), "{not json");

      expect(await lastFor("review-loop", setup)).toEqual({ id: "t2", type: "result", result: null });
    });
  });

  it("answers null for other-line when only review-loop was remembered", async () => {
    await withPastRunSetup(async (setup) => {
      await rememberLastTest(setup.collectionDir, "review-loop", { workspace: setup.workspace, entered: { topic: "tides" } });

      expect(await lastFor("other-line", setup)).toEqual({ id: "t2", type: "result", result: null });
    });
  });
});
