import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

const created = (collectionDir: string, id: string, experiment: Record<string, unknown>) =>
  answerFrame(JSON.stringify({ id: "c1", type: "experiment.create", experiment_id: id, experiment }), { ...IDLE_CONTEXT, collectionDir });

const emptyPack = () => mkdtempSync(join(tmpdir(), "experiment-create-"));
const fileOf = (pack: string, id: string, name: string) => join(pack, "experiments", id, name);

describe("experiment.create", () => {
  it("answers the id it created", async () => {
    expect(await created(emptyPack(), "alpha", { line: "flow" })).toEqual({ id: "c1", type: "result", result: { created: "alpha" } });
  });

  it("writes the experiment.json of a new experiment with its id", async () => {
    const pack = emptyPack();

    await created(pack, "alpha", { line: "flow" });

    expect(JSON.parse(readFileSync(fileOf(pack, "alpha", "experiment.json"), "utf8"))).toEqual({ id: "alpha", line: "flow" });
  });

  it("writes the .gitignore that keeps transcripts and diffs out of git", async () => {
    const pack = emptyPack();

    await created(pack, "alpha", { line: "flow" });

    expect(readFileSync(fileOf(pack, "alpha", ".gitignore"), "utf8")).toBe("transcript.jsonl\ndiff.patch\n");
  });

  it("refuses an id already used, naming it", async () => {
    const pack = emptyPack();

    mkdirSync(join(pack, "experiments", "alpha"), { recursive: true });

    expect(await created(pack, "alpha", { line: "flow" })).toMatchObject({ type: "refused", reason: expect.stringContaining("alpha") });
  });

  it("leaves the experiment.json of an id already used untouched", async () => {
    const pack = emptyPack();

    mkdirSync(join(pack, "experiments", "alpha"), { recursive: true });
    writeFileSync(fileOf(pack, "alpha", "experiment.json"), "original");
    await created(pack, "alpha", { line: "flow" });

    expect(readFileSync(fileOf(pack, "alpha", "experiment.json"), "utf8")).toBe("original");
  });

  it("refuses an id that is a path", async () => {
    expect(await created(emptyPack(), "../escape", { line: "flow" })).toMatchObject({ type: "refused" });
  });

  it("writes nothing for an id that is a path", async () => {
    const pack = emptyPack();

    await created(pack, "../escape", { line: "flow" });

    expect(existsSync(join(pack, "experiments"))).toBe(false);
  });
});
