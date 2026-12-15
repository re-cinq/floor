// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { collectionView } from "../../../src/backend/collection-view";
import type { CellResult } from "@protocol";
import { StudioConnection } from "@/socket/studio-connection";
import ExperimentTabs from "./ExperimentTabs";
import { EXPERIMENTS_COLLECTION } from "./experiments-acceptance.fixtures";

const PLAN = { id: "alpha", count: 1, cells: [{ task: "t-1", arm: "claude-haiku-5-5", replicate: 1 }], estimate: { waves: 1, maxCostUsd: 1, unpriced: [] } };

const resultsOf = (shown: string, cells: CellResult[]) => ({ current: "v1", shown, versions: [{ version: shown, cells: cells.length, latest_at: "2026-12-12T00:00:00.000Z" }], cells, judge_cost_usd: 0, summary: { version: shown, weights: { quality: 6, cost: 2, time: 2 }, arms: [], judge_cost_usd: 0 } });

async function renderTabs(stored: CellResult[] = [], runExperimentCell: StudioConnection["runExperimentCell"] = () => new Promise(() => undefined), shown = "v1") {
  const studio = new StudioConnection({ socket: "ws://unused", token: "unused" });

  studio.readExperiment = () => Promise.resolve({ experiment: { line: "review-loop", station: "draft" } });
  studio.validateExperiment = () => Promise.resolve({ problems: [] });
  studio.planExperiment = () => Promise.resolve(PLAN);
  studio.experimentResults = () => Promise.resolve(resultsOf(shown, stored.splice(0)));
  studio.runExperimentCell = runExperimentCell;
  studio.experimentTranscript = () => Promise.resolve({ lines: [{ stream: "stdout", text: "Working." }] });
  studio.experimentDiff = () => Promise.resolve({ patch: "" });
  studio.experimentProduced = () => Promise.resolve({ files: [] });
  const collection = collectionView(EXPERIMENTS_COLLECTION, { hostKeys: [], groups: [] });
  const view = render(<ExperimentTabs studio={studio} collection={collection} experimentId="alpha" />);

  await act(async () => undefined);

  return { changeCollection: () => act(async () => view.rerender(<ExperimentTabs studio={studio} collection={{ ...collection }} experimentId="alpha" />)) };
}

const DONE: CellResult = {
  task: "t-1",
  arm: "claude-haiku-5-5",
  replicate: 1,
  permission: "acceptEdits",
  fingerprint: { station_version: "v1", prompt_sha256: "", model: "claude-haiku-5-5", cli_version: "", start_sha: "" },
  state: "done",
  outcome: "success",
  produced: [],
  exit_code: 0,
  wall_ms: 1,
  started_at: "2026-12-12T00:00:00.000Z",
};

describe("ExperimentTabs", () => {
  it("shows running with Run disabled for a started cell after switching to Edit and back to Plan", async () => {
    await renderTabs();
    await userEvent.click(screen.getByRole("tab", { name: "Plan" }));
    await userEvent.click(within(await screen.findByRole("row", { name: /t-1/ })).getByRole("button", { name: "Run" }));
    await userEvent.click(screen.getByRole("tab", { name: "Edit" }));
    await userEvent.click(screen.getByRole("tab", { name: "Plan" }));
    const row = await screen.findByRole("row", { name: /t-1/ });

    expect({ state: within(row).queryByText("running")?.textContent, runDisabled: (within(row).getByRole("button", { name: "Run" }) as HTMLButtonElement).disabled }).toEqual({ state: "running", runDisabled: true });
  });

  it("reads the results again when the collection changes, so one of an earlier station version goes back to not run", async () => {
    const { changeCollection } = await renderTabs([DONE]);

    await userEvent.click(screen.getByRole("tab", { name: "Plan" }));
    const before = (await screen.findByRole("button", { name: "done: success" })).textContent;

    await changeCollection();

    expect({ before, after: screen.getByRole("cell", { name: "not run" }).textContent }).toEqual({ before: "done: success", after: "not run" });
  });

  it("shows not run on Plan for a cell that only an older station version has", async () => {
    await renderTabs([DONE], undefined, "v0");
    await userEvent.click(screen.getByRole("tab", { name: "Plan" }));
    const row = await screen.findByRole("row", { name: /t-1/ });

    expect(within(row).getByText("not run").textContent).toBe("not run");
  });

  it("shows error: rate limit with Run disabled for a cell that ended in an error", async () => {
    await renderTabs([{ ...DONE, state: "error", outcome: undefined, reason: "rate limit" }]);
    await userEvent.click(screen.getByRole("tab", { name: "Plan" }));
    const row = await screen.findByRole("row", { name: /t-1/ });

    expect({ state: within(row).queryByTitle("Open the diff and the transcript")?.textContent, runDisabled: (within(row).getByRole("button", { name: "Run" }) as HTMLButtonElement).disabled }).toEqual({ state: "error: rate limit", runDisabled: true });
  });

  it("closes the open transcript when its cell goes back to not run", async () => {
    const { changeCollection } = await renderTabs([DONE]);

    await userEvent.click(screen.getByRole("tab", { name: "Plan" }));
    await userEvent.click(await screen.findByRole("button", { name: "done: success" }));
    const opened = screen.queryAllByRole("region", { name: "Transcript" }).length;

    await changeCollection();

    expect({ opened, left: screen.queryAllByRole("region", { name: "Transcript" }).length }).toEqual({ opened: 1, left: 0 });
  });

  it("says No changes in the Diff of a cell whose agent left an empty patch", async () => {
    await renderTabs([DONE]);
    await userEvent.click(screen.getByRole("tab", { name: "Plan" }));
    await userEvent.click(await screen.findByRole("button", { name: "done: success" }));

    expect(within(await screen.findByRole("region", { name: "Diff" })).getByText("No changes").tagName).toBe("PRE");
  });

  it("shows why a cell was refused and enables its Run again", async () => {
    await renderTabs([], () => Promise.reject(new Error("setup failed: boom")));
    await userEvent.click(screen.getByRole("tab", { name: "Plan" }));
    const row = await screen.findByRole("row", { name: /t-1/ });

    await userEvent.click(within(row).getByRole("button", { name: "Run" }));

    expect({ alert: (await screen.findByRole("alert")).textContent, runDisabled: (within(row).getByRole("button", { name: "Run" }) as HTMLButtonElement).disabled }).toEqual({ alert: "setup failed: boom", runDisabled: false });
  });
});
