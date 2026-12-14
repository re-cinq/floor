// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { collectionView } from "../../../src/backend/collection-view";
import type { ExperimentResults as Results } from "@protocol";
import { StudioConnection } from "@/socket/studio-connection";
import ExperimentResults from "./ExperimentResults";
import { EXPERIMENTS_COLLECTION } from "./experiments-acceptance.fixtures";

const COLLECTION = collectionView(EXPERIMENTS_COLLECTION, { hostKeys: [], groups: [] });
const OLDER: Results = { current: "v2", shown: "v1", versions: [{ version: "v1", cells: 0, latest_at: "2026-12-12T00:00:00.000Z" }], cells: [], judge_cost_usd: 0, summary: { version: "v1", weights: { quality: 6, cost: 2, time: 2 }, arms: [], judge_cost_usd: 0 } };
const CELL = { task: "t-1", arm: "claude-haiku-5-5", permission: "acceptEdits" as const, fingerprint: { station_version: "v1", prompt_sha256: "", model: "", cli_version: "", start_sha: "" }, produced: [], exit_code: 0, wall_ms: 1000, started_at: "2026-12-12T00:00:00.000Z" };

afterEach(() => window.history.replaceState(null, "", "#"));

function studioOf(read: Pick<StudioConnection, "experimentResults" | "readExperiment">): StudioConnection {
  return Object.assign(new StudioConnection({ socket: "ws://unused", token: "unused" }), read);
}

const resultsOn = (studio: StudioConnection, saves = 0) => <ExperimentResults studio={studio} experimentId="alpha" stamp={{ collection: COLLECTION, saves, cells: undefined }} />;

describe("ExperimentResults", () => {
  it("shows version v1 when the address names v9, which has no results", async () => {
    window.history.replaceState(null, "", "#experiment=alpha&version=v9");
    render(
      resultsOn(
        studioOf({
          experimentResults: (experimentId, version) => (version === "v9" ? Promise.reject(new Error(`${experimentId} has no results for version v9`)) : Promise.resolve(OLDER)),
          readExperiment: () => Promise.resolve({ experiment: { station: "draft" } }),
        }),
      ),
    );

    expect(((await screen.findByRole("combobox", { name: "Version" })) as HTMLSelectElement).value).toBe("v1");
  });

  it("says why when the results are refused, instead of No results yet", async () => {
    render(
      resultsOn(
        studioOf({
          experimentResults: () => Promise.reject(new Error("collection unreadable")),
          readExperiment: () => Promise.resolve({ experiment: { station: "draft" } }),
        }),
      ),
    );

    expect({ alert: (await screen.findByRole("alert")).textContent, empty: screen.queryByText("No results yet") }).toEqual({ alert: "collection unreadable", empty: null });
  });

  it("names station review in the older-version line once a save changed it from draft", async () => {
    const stations = ["draft", "review"];
    const studio = studioOf({
      experimentResults: () => Promise.resolve(OLDER),
      readExperiment: () => Promise.resolve({ experiment: { station: stations.shift() } }),
    });
    const { rerender } = render(resultsOn(studio));
    const before = (await screen.findByText(/older version of draft/)).textContent;

    await act(async () => rerender(resultsOn(studio, 1)));

    expect({ before, after: screen.getByText(/older version of/).textContent }).toEqual({
      before: "These results are for an older version of draft. The station has changed since.",
      after: "These results are for an older version of review. The station has changed since.",
    });
  });

  // lore:validates docs/experiments.md#running-on-a-cluster
  it("says in Outcome that the remote branch of a scored cluster cell could not be deleted", async () => {
    render(
      resultsOn(
        studioOf({
          experimentResults: () => Promise.resolve({ ...OLDER, cells: [{ ...CELL, replicate: 1, state: "done", outcome: "success", cleanup_error: "remote refused" }] }),
          readExperiment: () => Promise.resolve({ experiment: { station: "draft" } }),
        }),
      ),
    );
    const cellsTable = (await screen.findAllByRole("table")).at(-1) as HTMLElement;
    const row = within(cellsTable).getAllByRole("row").at(1) as HTMLElement;

    expect(within(row).getAllByRole("cell").at(3)?.textContent).toBe("success, branch not deleted: remote refused");
  });

  it("says in Files and Acceptance why a cell could not be scored, and in Outcome why a cell ended in an error", async () => {
    render(
      resultsOn(
        studioOf({
          experimentResults: () =>
            Promise.resolve({
              ...OLDER,
              cells: [
                { ...CELL, replicate: 1, state: "done", outcome: "success", score_error: "not a git repository", acceptance_error: "setup failed" },
                { ...CELL, replicate: 2, state: "error", reason: "rate limit" },
              ],
            }),
          readExperiment: () => Promise.resolve({ experiment: { station: "draft" } }),
        }),
      ),
    );
    const cellsTable = (await screen.findAllByRole("table")).at(-1) as HTMLElement;
    const rows = within(cellsTable).getAllByRole("row").slice(1);

    expect(rows.map((row) => within(row).getAllByRole("cell").map(({ textContent }) => textContent))).toEqual([
      ["t-1", "claude-haiku-5-5", "1", "success", "not scored: not a git repository", "not scored: setup failed", "–", "not stated", "1.0s", "–"],
      ["t-1", "claude-haiku-5-5", "2", "error: rate limit", "–", "–", "–", "not stated", "1.0s", "–"],
    ]);
  });

  it("reads 0 · 2 errors and a dash in Worked for an arm with no finished cell, and a dash in Cost per working result for a priced arm where nothing worked", async () => {
    const spread = (value: number) => ({ p25: value, median: value, p75: value });
    const arm = { judge_mean: null, success_rate: 0, quality: 0, working: 0, cost_per_working_usd: null, score: 0 };
    render(
      resultsOn(
        studioOf({
          experimentResults: () =>
            Promise.resolve({
              ...OLDER,
              summary: {
                ...OLDER.summary,
                arms: [
                  { ...arm, arm: "claude-sonnet-5-5", cells: 2, errors: 0, cost_usd: spread(0.1), wall_ms: spread(1000), few: false, rank: 1 },
                  { ...arm, arm: "claude-haiku-5-5", cells: 0, errors: 2, cost_usd: null, wall_ms: spread(0), few: true, rank: 2 },
                ],
              },
            }),
          readExperiment: () => Promise.resolve({ experiment: { station: "draft" } }),
        }),
      ),
    );
    const rankingTable = (await screen.findAllByRole("table"))[0] as HTMLElement;
    const rows = within(rankingTable).getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell").map(({ textContent }) => textContent));

    expect(rows.map((row) => [row[2], row[3], row[7]])).toEqual([
      ["2", "0%", "–"],
      ["0 · 2 errors", "–", "unpriced"],
    ]);
  });

  it("says expected another outcome when the cell missed one its task no longer names", async () => {
    render(
      resultsOn(
        studioOf({
          experimentResults: () => Promise.resolve({ ...OLDER, cells: [{ ...CELL, replicate: 1, state: "done", outcome: "success", outcome_matches: false }] }),
          readExperiment: () => Promise.resolve({ experiment: { station: "draft", tasks: [{ id: "t-1" }] } }),
        }),
      ),
    );

    expect((await screen.findByRole("cell", { name: /success/ })).textContent).toBe("success, expected another outcome");
  });

  it("paints each Ranking row with the colour of its arm's place in the file, not its rank", async () => {
    const arm = (name: string, rank: number) => ({ arm: name, cells: 0, errors: 0, working: 0, success_rate: 0, judge_mean: null, quality: 0, cost_usd: null, wall_ms: { p25: 0, median: 0, p75: 0 }, cost_per_working_usd: null, few: false, score: 0, rank });
    const results = { ...OLDER, summary: { ...OLDER.summary, arms: [arm("claude-haiku-5-5", 2), arm("gpt-6", 1)] } };
    const experiment = { station: "draft", arms: [{ model: "claude-haiku-5-5" }, { model: "gpt-6" }] };
    render(resultsOn(studioOf({ experimentResults: () => Promise.resolve(results), readExperiment: () => Promise.resolve({ experiment }) })));

    await screen.findAllByRole("row", { name: /claude-haiku-5-5/ });
    const fillOf = (name: string) => screen.getByRole("row", { name: new RegExp(name) }).querySelector("span")?.getAttribute("style");

    expect({ haiku: fillOf("claude-haiku-5-5"), gpt: fillOf("gpt-6") }).toEqual({ haiku: "background-color: var(--chart-arm-1);", gpt: "background-color: var(--chart-arm-2);" });
  });
});
