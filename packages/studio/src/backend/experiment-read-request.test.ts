import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

function packWith(id: string, text: string): string {
  const pack = mkdtempSync(join(tmpdir(), "experiment-read-"));

  mkdirSync(join(pack, "experiments", id), { recursive: true });
  writeFileSync(join(pack, "experiments", id, "experiment.json"), text);

  return pack;
}

const read = (collectionDir: string, id: string) => answerFrame(JSON.stringify({ id: "e1", type: "experiment.read", experiment_id: id }), { ...IDLE_CONTEXT, collectionDir });

describe("experiment.read", () => {
  it("answers the experiment.json of experiments/<id>/ as parsed json", async () => {
    expect(await read(packWith("alpha", JSON.stringify({ id: "alpha", line: "flow" })), "alpha")).toEqual({ id: "e1", type: "result", result: { experiment: { id: "alpha", line: "flow" } } });
  });

  it("refuses an id with no experiment folder", async () => {
    expect(await read(packWith("alpha", "{}"), "ghost")).toMatchObject({ id: "e1", type: "refused" });
  });

  it("refuses an id that climbs out of experiments/", async () => {
    expect(await read(packWith("alpha", "{}"), "../alpha")).toMatchObject({ id: "e1", type: "refused" });
  });
});
