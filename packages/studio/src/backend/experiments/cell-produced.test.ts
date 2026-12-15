import { describe, expect, it } from "vitest";
import { agentMarkdown, lineYaml } from "../collection-view.fixtures.js";
import { collectionView } from "../collection-view.js";
import { cellCollectionFiles } from "../experiment-run-cell.fixtures.js";
import { producesOf } from "./cell-produced.js";

const TWO_LINES = collectionView(
  [...cellCollectionFiles(), { path: "other/assembly-line.yaml", text: lineYaml("other", "worker") }, { path: "other/agents/worker.md", text: agentMarkdown("Work.") }],
  { hostKeys: [], groups: [] },
);

describe("producesOf", () => {
  it("lists draft.md of station work on line flow when another line also has a work station", () => {
    expect(producesOf(TWO_LINES, "flow", "work")).toMatchObject([{ name: "draft", kind: "file", path: "draft.md" }]);
  });

  it("lists nothing for a station the line does not have", () => {
    expect(producesOf(TWO_LINES, "flow", "missing")).toEqual([]);
  });
});
