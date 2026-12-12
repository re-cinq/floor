import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { answerFrame } from "./requests.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";

function packWith(folders: Record<string, string | undefined>): string {
  const pack = mkdtempSync(join(tmpdir(), "experiment-list-"));

  for (const [id, text] of Object.entries(folders)) {
    mkdirSync(join(pack, "experiments", id), { recursive: true });
    if (text !== undefined) writeFileSync(join(pack, "experiments", id, "experiment.json"), text);
  }

  return pack;
}

const listed = (collectionDir: string) => answerFrame(JSON.stringify({ id: "e1", type: "experiment.list" }), { ...IDLE_CONTEXT, collectionDir });

describe("experiment.list", () => {
  it("lists each experiments/<id>/ folder with its line when it has one, sorted by id", async () => {
    const pack = packWith({ beta: JSON.stringify({ id: "beta", line: "flow" }), alpha: JSON.stringify({ id: "alpha", line: "review-loop" }), empty: undefined });

    expect(await listed(pack)).toEqual({ id: "e1", type: "result", result: [{ id: "alpha", line: "review-loop" }, { id: "beta", line: "flow" }, { id: "empty" }] });
  });

  it("lists a folder whose experiment.json is not json with no line", async () => {
    expect(await listed(packWith({ broken: "{nope" }))).toEqual({ id: "e1", type: "result", result: [{ id: "broken" }] });
  });

  it("lists a folder whose experiment.json has the number 7 as line with no line", async () => {
    expect(await listed(packWith({ numbered: JSON.stringify({ id: "numbered", line: 7 }) }))).toEqual({ id: "e1", type: "result", result: [{ id: "numbered" }] });
  });

  it("answers [] when the pack has no experiments folder", async () => {
    expect(await listed(mkdtempSync(join(tmpdir(), "experiment-list-")))).toEqual({ id: "e1", type: "result", result: [] });
  });
});
