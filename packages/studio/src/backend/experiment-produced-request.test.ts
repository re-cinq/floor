import { symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { experimentProducedHandler } from "./experiment-produced-request.js";
import { PRODUCED_ASKED, packWithFinishedCell } from "./experiment-produced.fixtures.js";

afterEach(() => vi.unstubAllEnvs());

describe("experiment.produced of a finished cell", () => {
  it("answers draft.md with its text and size when the station wrote it containing '# Retry notes'", async () => {
    const { context } = packWithFinishedCell({ produced: [{ name: "draft", found: true }], files: { "draft.md": "# Retry notes" } });

    expect(await experimentProducedHandler.handle(context, PRODUCED_ASKED)).toEqual({ files: [{ path: "draft.md", found: true, size: 13, text: "# Retry notes" }] });
  });
});

describe("experiment.produced reads only what the station declares, inside the run folder", () => {
  const answerOf = (answer: Promise<unknown>) => answer.then((result) => result, (error: Error) => ({ refused: error.message }));

  it("answers draft.md as not written when cell.json has draft found false, though a draft.md lies in the run folder", async () => {
    const { context } = packWithFinishedCell({ produced: [{ name: "draft", found: false }], files: { "draft.md": "stale" } });

    expect(await experimentProducedHandler.handle(context, PRODUCED_ASKED)).toEqual({ files: [{ path: "draft.md", found: false }] });
  });

  it("answers draft.md as not written when cell.json says found but the run folder holds no such file", async () => {
    const { context } = packWithFinishedCell({ produced: [{ name: "draft", found: true }], files: {} });

    expect(await experimentProducedHandler.handle(context, PRODUCED_ASKED)).toEqual({ files: [{ path: "draft.md", found: false }] });
  });

  it("answers no files when the cell has not finished", async () => {
    const { context } = packWithFinishedCell({ produced: [], files: {}, finished: false });

    expect(await experimentProducedHandler.handle(context, PRODUCED_ASKED)).toEqual({ files: [] });
  });

  it("refuses a produce path '../secret.txt' and reads nothing outside the run folder", async () => {
    const { context, runFolder } = packWithFinishedCell({ produced: [{ name: "draft", found: true }], files: {}, draftPath: "../secret.txt" });

    writeFileSync(join(runFolder, "..", "secret.txt"), "top secret");

    expect(await answerOf(experimentProducedHandler.handle(context, PRODUCED_ASKED))).toEqual({ refused: 'produced path "../secret.txt" leaves the run folder' });
  });

  it("refuses a draft.md that is a link to a file outside the run folder", async () => {
    const { context, runFolder, collectionDir } = packWithFinishedCell({ produced: [{ name: "draft", found: true }], files: {} });

    symlinkSync(join(collectionDir, "experiments", "alpha", "experiment.json"), join(runFolder, "draft.md"));

    expect(await answerOf(experimentProducedHandler.handle(context, PRODUCED_ASKED))).toEqual({ refused: expect.stringContaining("leaves the run folder") });
  });

  it("answers the name and size only for a binary draft.md of 4 bytes", async () => {
    const { context } = packWithFinishedCell({ produced: [{ name: "draft", found: true }], files: { "draft.md": Buffer.from([1, 0, 2, 3]) } });

    expect(await experimentProducedHandler.handle(context, PRODUCED_ASKED)).toEqual({ files: [{ path: "draft.md", found: true, size: 4 }] });
  });

  it("answers the name and size only for a text draft.md of 200001 bytes", async () => {
    const { context } = packWithFinishedCell({ produced: [{ name: "draft", found: true }], files: { "draft.md": "a".repeat(200_001) } });

    expect(await experimentProducedHandler.handle(context, PRODUCED_ASKED)).toEqual({ files: [{ path: "draft.md", found: true, size: 200_001 }] });
  });

  it("answers the text of a draft.md of exactly 200000 bytes", async () => {
    const { context } = packWithFinishedCell({ produced: [{ name: "draft", found: true }], files: { "draft.md": "a".repeat(200_000) } });

    expect(await experimentProducedHandler.handle(context, PRODUCED_ASKED)).toEqual({ files: [{ path: "draft.md", found: true, size: 200_000, text: "a".repeat(200_000) }] });
  });

  it("answers draft.md as not written when the declared path is a folder", async () => {
    const { context } = packWithFinishedCell({ produced: [{ name: "draft", found: true }], files: { "draft.md/inner.txt": "x" } });

    expect(await experimentProducedHandler.handle(context, PRODUCED_ASKED)).toEqual({ files: [{ path: "draft.md", found: false }] });
  });
});
