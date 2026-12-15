// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { ExperimentResults as Results } from "@protocol";
import { collectionView } from "../../../src/backend/collection-view";
import { StudioConnection } from "@/socket/studio-connection";
import ExperimentResults from "./ExperimentResults";
import { EXPERIMENTS_COLLECTION } from "./experiments-acceptance.fixtures";

const COLLECTION = collectionView(EXPERIMENTS_COLLECTION, { hostKeys: [], groups: [] });
const spread = (value: number) => ({ p25: value, median: value, p75: value });
const ARM = { arm: "claude-haiku-5-5", cells: 1, errors: 0, working: 1, success_rate: 1, judge_mean: null, quality: 1, wall_ms: spread(1000), few: false, score: 1, rank: 1 };
const CELL = { task: "t-1", arm: "claude-haiku-5-5", replicate: 1, state: "done" as const, permission: "acceptEdits" as const, fingerprint: { station_version: "v1", prompt_sha256: "", model: "", cli_version: "", start_sha: "" }, produced: [], exit_code: 0, wall_ms: 1000, started_at: "2026-12-12T00:00:00.000Z" };

afterEach(() => window.history.replaceState(null, "", "#"));

async function tablesFor(cost: number, judgeCost = 0, judge?: NonNullable<Results["cells"][number]["judge"]>) {
  const results: Results = {
    current: "v1",
    shown: "v1",
    versions: [{ version: "v1", cells: 1, latest_at: "2026-12-12T00:00:00.000Z" }],
    cells: [{ ...CELL, cost_usd: cost, ...(judge && { judge }) }],
    judge_cost_usd: judgeCost,
    summary: { version: "v1", weights: { quality: 6, cost: 2, time: 2 }, judge_cost_usd: judgeCost, arms: [{ ...ARM, cost_usd: spread(cost), cost_per_working_usd: cost }] },
  };
  const studio = Object.assign(new StudioConnection({ socket: "ws://unused", token: "unused" }), {
    experimentResults: () => Promise.resolve(results),
    readExperiment: () => Promise.resolve({ experiment: { station: "draft", tasks: [{ id: "t-1" }] } }),
    experimentProduced: () => Promise.resolve({ files: [] }),
  });
  render(<ExperimentResults studio={studio} experimentId="alpha" stamp={{ collection: COLLECTION, saves: 0, cells: undefined }} />);
  const tables = await screen.findAllByRole("table");
  const rowOf = (table: HTMLElement | undefined) => within(table as HTMLElement).getAllByRole("row")[1] as HTMLElement;
  const cellTexts = (row: HTMLElement) => within(row).getAllByRole("cell").map(({ textContent }) => String(textContent));
  const [, , , , , rankingCost, , perWorking] = cellTexts(rowOf(tables[0]));

  return { rankingCost, perWorking, cellsRow: String(rowOf(tables.at(-1)).textContent) };
}

describe("ExperimentResults costs", () => {
  it.each([
    [0.0037, "$0.0037$0.0037–$0.0037", "$0.0037"],
    [0.1328, "$0.13$0.13–$0.13", "$0.13"],
    [0, "$0.00$0.00–$0.00", "$0.00"],
  ])("prints a cell that cost %s as %s in Ranking and %s in the cells table", async (cost, rankingCost, formatted) => {
    const printed = await tablesFor(cost);

    expect({ rankingCost: printed.rankingCost, perWorking: printed.perWorking, inCells: printed.cellsRow.includes(`${formatted}1.0s`) }).toEqual({ rankingCost, perWorking: formatted, inCells: true });
  });
});

describe("ExperimentResults judge cost", () => {
  it("prints a judge cost of 0.0021 as Judge cost: $0.0021", async () => {
    await tablesFor(0.1328, 0.0021);

    expect(screen.getByText("Judge cost: $0.0021").textContent).toEqual("Judge cost: $0.0021");
  });
});

describe("ExperimentResults opened cell judge cost", () => {
  it("prints the opened cell's judge cost of 0.0012 as Judge cost: $0.0012", async () => {
    await tablesFor(0.1328, 0, { model: "claude-sonnet-5-5", correctness: 4, completeness: 4, rationale: "Clear.", cost_usd: 0.0012 });
    await userEvent.click(screen.getByRole("button", { name: "t-1" }));

    expect((await screen.findByText("Judge cost: $0.0012")).textContent).toEqual("Judge cost: $0.0012");
  });
});
