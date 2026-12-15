// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { CellResult, ExperimentResults as Results } from "@protocol";
import { collectionView } from "../../../src/backend/collection-view";
import { StudioConnection } from "@/socket/studio-connection";
import ExperimentResults from "./ExperimentResults";
import { EXPERIMENTS_COLLECTION } from "./experiments-acceptance.fixtures";

const COLLECTION = collectionView(EXPERIMENTS_COLLECTION, { hostKeys: [], groups: [] });
const BASE_CELL: CellResult = {
  task: "t-1",
  arm: "claude-haiku-5-5",
  replicate: 1,
  permission: "acceptEdits",
  state: "done",
  outcome: "success",
  fingerprint: { station_version: "v1", prompt_sha256: "", model: "claude-haiku-5-5", cli_version: "cluster:east", start_sha: "1111111111111111111111111111111111111111" },
  produced: [],
  exit_code: null,
  wall_ms: 1000,
  started_at: "2026-12-12T00:00:00.000Z",
  reference: { files: ["app.txt"], additions: 1, deletions: 1, reference_files: ["app.txt"], jaccard_files: 1 },
  acceptance: { red_on_base: true, green_after: true, passed: true, tail: "", timed_out: false },
  checks: { checks: [{ name: "has-app", passed: true, timed_out: false, exit_code: 0, tail: "", wall_ms: 5 }] },
};
const CLEANUP_ERROR_TEXT = "delete refused by remote policy";
const WEIGHTS = { quality: 6, cost: 2, time: 2 };

afterEach(() => window.history.replaceState(null, "", "#"));

function studioOf(results: Results): StudioConnection {
  return Object.assign(new StudioConnection({ socket: "ws://unused", token: "unused" }), {
    experimentResults: () => Promise.resolve(results),
    readExperiment: () => Promise.resolve({ experiment: { station: "draft", arms: [{ model: "claude-haiku-5-5" }], tasks: [{ id: "t-1" }] } }),
  });
}

describe("ExperimentResults cluster cleanup error", () => {
  it("shows cleanup_error on the cell in the Results tab while keeping its scores", async () => {
    const cellWithCleanupError: CellResult = Object.assign({ ...BASE_CELL }, { cleanup_error: CLEANUP_ERROR_TEXT });
    const results: Results = {
      current: "v1",
      shown: "v1",
      versions: [{ version: "v1", cells: 1, latest_at: "2026-12-12T00:00:00.000Z" }],
      cells: [cellWithCleanupError],
      judge_cost_usd: 0,
      summary: { version: "v1", weights: WEIGHTS, arms: [], judge_cost_usd: 0 },
    };

    render(<ExperimentResults studio={studioOf(results)} experimentId="alpha" stamp={{ collection: COLLECTION, saves: 0, cells: undefined }} />);
    const cellsTable = (await screen.findAllByRole("table")).at(-1) as HTMLElement;
    const row = within(cellsTable).getAllByRole("row").at(1) as HTMLElement;

    expect({
      filesCell: within(row).getByText(/100% of the reference's files/),
      acceptanceCell: within(row).getByText("passed"),
      checksCell: within(row).getByText("1 of 1"),
      showsCleanupError: String(row.textContent).includes(CLEANUP_ERROR_TEXT),
    }).toEqual({
      filesCell: expect.anything(),
      acceptanceCell: expect.anything(),
      checksCell: expect.anything(),
      showsCleanupError: true,
    });
  });
});
