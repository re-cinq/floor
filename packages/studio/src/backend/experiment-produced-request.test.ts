import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { collectionView } from "./collection-view.js";
import { experimentProducedHandler } from "./experiment-produced-request.js";
import { cellCollectionFiles, createSubjectRepo, experimentSpec, writeExperimentSetup } from "./experiment-run-cell.fixtures.js";
import { IDLE_CONTEXT } from "./requests.fixtures.js";
import { cellsRootOf } from "./experiments/cells-root.js";
import { cellCheckoutFolderOf, cellRunFolderOf } from "./experiments/cell-checkout.js";
import { stationVersionOf } from "./experiments/station-version.js";

const CELL_VIEW = collectionView(cellCollectionFiles(), { hostKeys: [], groups: [] });
const ASKED = { id: "p1", type: "experiment.produced", experiment_id: "alpha", task: "t-1", arm: "claude-haiku-5-5", replicate: 1 } as const;

afterEach(() => {
  vi.unstubAllEnvs();
});

function alphaPack(): { collectionDir: string; runFolder: string } {
  const collectionDir = mkdtempSync(join(tmpdir(), "experiment-produced-"));
  const cache = mkdtempSync(join(tmpdir(), "experiment-produced-cache-"));
  const { repo, startSha } = createSubjectRepo([]);

  vi.stubEnv("XDG_CACHE_HOME", cache);
  writeExperimentSetup(collectionDir, "alpha", experimentSpec(repo, startSha));
  const version = stationVersionOf(CELL_VIEW, "flow", "work");
  const checkout = cellCheckoutFolderOf({ root: cellsRootOf(collectionDir), experiment: "alpha", version, task: "t-1", arm: "claude-haiku-5-5", replicate: 1 });

  mkdirSync(cellRunFolderOf(checkout), { recursive: true });

  return { collectionDir, runFolder: cellRunFolderOf(checkout) };
}

const answerOf = (collectionDir: string) => experimentProducedHandler.handle({ ...IDLE_CONTEXT, readCollection: async () => CELL_VIEW, collectionDir }, ASKED);

describe("experiment.produced reads what a cell's station declared it produces from the cell's run folder", () => {
  it("returns the text of a produced file the cell wrote", async () => {
    const { collectionDir, runFolder } = alphaPack();

    writeFileSync(join(runFolder, "draft.md"), "# Retry notes\n");

    expect(await answerOf(collectionDir)).toEqual({ produced: [{ path: "draft.md", found: true, text: "# Retry notes\n", size: 14 }] });
  });

  it("returns only the size of a binary produced file", async () => {
    const { collectionDir, runFolder } = alphaPack();

    writeFileSync(join(runFolder, "draft.md"), Buffer.from([0x89, 0x50, 0x00, 0x0d]));

    expect(await answerOf(collectionDir)).toEqual({ produced: [{ path: "draft.md", found: true, size: 4, binary: true }] });
  });

  it("reports a produced file the cell did not write as not found", async () => {
    expect(await answerOf(alphaPack().collectionDir)).toEqual({ produced: [{ path: "draft.md", found: false }] });
  });
});
