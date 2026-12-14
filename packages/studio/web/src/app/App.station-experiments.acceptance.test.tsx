// @vitest-environment jsdom
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Summary } from "@protocol";
import { collectionView } from "../../../src/backend/collection-view";
import { agentMarkdown } from "../../../src/backend/collection-view.fixtures";
import { stationVersionOf } from "../../../src/backend/experiments/station-version";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, EXPERIMENTS_COLLECTION, writeExperimentFile } from "./experiments-acceptance.fixtures";

const VIEW = collectionView(EXPERIMENTS_COLLECTION, { hostKeys: [], groups: [] });
const DRAFT_VERSION = stationVersionOf(VIEW, "review-loop", "draft");
const POLISH_VERSION = stationVersionOf(VIEW, "review-loop", "polish");
const OLDER_VERSION = "0123456789ab";

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
});

function writeCell(dir: string, id: string, fields: { version: string; arm: string; startedAt: string }): void {
  const folder = join(dir, "experiments", id, "cells", fields.version, "t-1", fields.arm, "rep-1");

  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "cell.json"),
    JSON.stringify({
      task: "t-1",
      arm: fields.arm,
      replicate: 1,
      permission: "acceptEdits",
      state: "done",
      fingerprint: { station_version: fields.version, prompt_sha256: "b", model: fields.arm, cli_version: "1", start_sha: "c" },
      outcome: "success",
      produced: [],
      exit_code: 0,
      wall_ms: 5,
      started_at: fields.startedAt,
    }),
  );
}

function storeRankOneSummary(dir: string, id: string, version: string, bestArm: string): void {
  const spread = { p25: 5, median: 5, p75: 5 };
  const summary: Summary = {
    version,
    weights: { quality: 6, cost: 2, time: 2 },
    arms: [{ arm: bestArm, cells: 1, errors: 0, working: 1, success_rate: 1, judge_mean: null, quality: 1, cost_usd: null, wall_ms: spread, cost_per_working_usd: null, few: true, score: 1, rank: 1 }],
    judge_cost_usd: 0,
  };

  writeFileSync(join(dir, "experiments", id, "summary.json"), JSON.stringify(summary));
}

function menuRowElements(panel: HTMLElement, ids: string[]): HTMLElement[] {
  const pattern = new RegExp(`^(?:${ids.map(escapeRegex).join("|")})\\b`);
  const candidates = (["menuitem", "link", "button"] as const).flatMap((role) => within(panel).queryAllByRole(role));

  return candidates
    .filter((element) => pattern.test(element.textContent))
    .sort((left, right) => (left === right ? 0 : left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}

function datePattern(iso: string): string {
  const date = new Date(iso);
  const formats = [
    date.toLocaleDateString(),
    date.toLocaleDateString([], { dateStyle: "medium" }),
    date.toLocaleDateString([], { dateStyle: "short" }),
  ];

  return `(?:${formats.map(escapeRegex).join("|")})`;
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function readUpdatedMenuAfterDelete(dir: string, panel: HTMLElement): Promise<string[]> {
  rmSync(join(dir, "experiments", "alpha-old"), { recursive: true, force: true });
  writeFileSync(join(dir, "flow/agents/worker.md"), agentMarkdown("Work again {ticket}."));

  const updatedButton = await within(panel).findByRole("button", { name: "Experiments · 1" });

  if (updatedButton.getAttribute("aria-expanded") !== "true") await userEvent.click(updatedButton);
  let rows: string[] = [];

  await waitFor(() => {
    rows = menuRowElements(panel, ["zeta-new", "alpha-old"]).map((row) => row.textContent);
    if (rows.length !== 1 || rows[0].startsWith("alpha-old")) throw new Error("menu has not dropped alpha-old yet");
  });

  return rows;
}

async function createDraftFromPolish(dir: string) {
  await userEvent.click(await screen.findByRole("button", { name: /^polish, agent/ }));
  const polishPanel = await screen.findByRole("tabpanel", { name: "Station" });

  await within(polishPanel).findByText("Polishes the draft before review.");
  await userEvent.click(await within(polishPanel).findByRole("button", { name: /^New experiment$/ }));
  await userEvent.type(await within(polishPanel).findByRole("textbox", { name: /experiment id/i }), "draft-2");
  await userEvent.click(await within(polishPanel).findByRole("button", { name: /^Create$/ }));

  await screen.findByRole("heading", { name: "draft-2" });
  await screen.findByRole("tab", { name: "Edit", selected: true });
  await screen.findByRole("tabpanel", { name: "Edit" });

  const createdFile = join(dir, "experiments", "draft-2", "experiment.json");

  return existsSync(createdFile) ? (JSON.parse(readFileSync(createdFile, "utf8")) as { line: string; station: string }) : undefined;
}

describe("App station experiments link", () => {
  it("lists a station's experiments newest first with date, best arm, and chip, excludes other stations and gone lines, and drops a deleted folder on reload", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);
    const repo = createGitSubjectRepo();
    const newerDate = "2026-12-05T12:00:00.000Z";
    const olderDate = "2026-12-01T12:00:00.000Z";

    writeExperimentFile(dir, { id: "zeta-new", line: "review-loop", station: "draft", ...repo });
    writeCell(dir, "zeta-new", { version: DRAFT_VERSION, arm: "claude-sonnet-5-5", startedAt: newerDate });
    storeRankOneSummary(dir, "zeta-new", DRAFT_VERSION, "claude-sonnet-5-5");

    writeExperimentFile(dir, { id: "alpha-old", line: "review-loop", station: "draft", ...repo });
    writeCell(dir, "alpha-old", { version: OLDER_VERSION, arm: "claude-haiku-5-5", startedAt: olderDate });

    writeExperimentFile(dir, { id: "polish-exp", line: "review-loop", station: "polish", ...repo });
    writeCell(dir, "polish-exp", { version: POLISH_VERSION, arm: "claude-sonnet-5-5", startedAt: "2026-12-06T12:00:00.000Z" });

    writeExperimentFile(dir, { id: "retired-exp", line: "retired-line", station: "draft", ...repo });
    writeCell(dir, "retired-exp", { version: OLDER_VERSION, arm: "claude-sonnet-5-5", startedAt: "2026-12-07T12:00:00.000Z" });

    await openPage(EXPERIMENTS_COLLECTION, { dir, hash: "&line=review-loop&node=draft", watchDebounceMs: 10 });
    const panel = await screen.findByRole("tabpanel", { name: "Station" });

    await userEvent.click(await within(panel).findByRole("button", { name: "Experiments · 2" }));
    const initialRows = menuRowElements(panel, ["zeta-new", "alpha-old", "polish-exp", "retired-exp"]).map((row) => row.textContent);
    const afterDeleteRows = await readUpdatedMenuAfterDelete(dir, panel);

    expect({ initialRows, afterDeleteRows }).toEqual({
      initialRows: [
        expect.stringMatching(new RegExp(`^zeta-new · ${datePattern(newerDate)} · claude-sonnet-5-5 · current$`)),
        expect.stringMatching(new RegExp(`^alpha-old · ${datePattern(olderDate)} · – · older version$`)),
      ],
      afterDeleteRows: [expect.stringMatching(new RegExp(`^zeta-new · ${datePattern(newerDate)} · claude-sonnet-5-5 · current$`))],
    });
  });

  it("opens the chosen experiment on its Results tab and sets the URL", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);
    const repo = createGitSubjectRepo();

    writeExperimentFile(dir, { id: "alpha", line: "review-loop", station: "draft", ...repo });
    writeCell(dir, "alpha", { version: DRAFT_VERSION, arm: "claude-sonnet-5-5", startedAt: "2026-12-05T12:00:00.000Z" });

    await openPage(EXPERIMENTS_COLLECTION, { dir, hash: "&line=review-loop&node=draft" });
    const panel = await screen.findByRole("tabpanel", { name: "Station" });

    await userEvent.click(await within(panel).findByRole("button", { name: "Experiments · 1" }));
    const [alphaRow] = menuRowElements(panel, ["alpha"]);

    await userEvent.click(alphaRow);

    await screen.findByRole("heading", { name: "alpha" });
    await screen.findByRole("tab", { name: "Results", selected: true });
    await screen.findByRole("tabpanel", { name: "Results" });

    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));

    expect({ experiment: params.get("experiment"), tab: params.get("tab") }).toEqual({ experiment: "alpha", tab: "Results" });
  });

  it("shows New experiment on an empty agent station, creates draft-2 with that line and station and opens Edit, and shows neither button on a human station", async () => {
    const flowFirstCollection = [...EXPERIMENTS_COLLECTION.slice(2), ...EXPERIMENTS_COLLECTION.slice(0, 2)];
    const dir = collectionOnDisk(flowFirstCollection);
    const repo = createGitSubjectRepo();

    writeExperimentFile(dir, { id: "alpha", line: "review-loop", station: "draft", ...repo });
    await openPage(flowFirstCollection, { dir, hash: "&line=review-loop&node=review" });

    const humanPanel = await screen.findByRole("tabpanel", { name: "Station" });

    await within(humanPanel).findByText("A human reviews the draft.");
    const humanButtons = {
      experimentsButton: within(humanPanel).queryByRole("button", { name: /^Experiments/ }),
      newExperimentButton: within(humanPanel).queryByRole("button", { name: /^New experiment$/ }),
    };
    const created = await createDraftFromPolish(dir);

    expect({
      humanButtons,
      line: created?.line,
      station: created?.station,
      urlExperiment: new URLSearchParams(window.location.hash.replace(/^#/, "")).get("experiment"),
    }).toEqual({
      humanButtons: { experimentsButton: null, newExperimentButton: null },
      line: "review-loop",
      station: "polish",
      urlExperiment: "draft-2",
    });
  });

  it("shows neither Experiments nor New experiment on a service station", async () => {
    const serviceCollection = EXPERIMENTS_COLLECTION.map((file) => (file.path === "review-loop/assembly-line.yaml" ? { ...file, text: file.text.replace("kind: human", "kind: service") } : file));
    const dir = collectionOnDisk(serviceCollection);
    const repo = createGitSubjectRepo();

    writeExperimentFile(dir, { id: "alpha", line: "review-loop", station: "draft", ...repo });
    await openPage(serviceCollection, { dir, hash: "&line=review-loop&node=review" });
    const servicePanel = await screen.findByRole("tabpanel", { name: "Station" });

    await within(servicePanel).findByText("A human reviews the draft.");

    expect({
      experimentsButton: within(servicePanel).queryByRole("button", { name: /^Experiments/ }),
      newExperimentButton: within(servicePanel).queryByRole("button", { name: /^New experiment$/ }),
    }).toEqual({ experimentsButton: null, newExperimentButton: null });
  });

  it("lists draft-2 in the Experiments sidebar after it is created from the Station panel", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);

    await openPage(EXPERIMENTS_COLLECTION, { dir, hash: "&line=review-loop&node=polish" });
    await createDraftFromPolish(dir);
    const sidebar = within(await screen.findByRole("navigation", { name: "Experiments" }));

    expect((await sidebar.findAllByRole("listitem")).map((listing) => listing.textContent)).toEqual(["draft-2"]);
  });

  it("shows the date of the later cell for an experiment of two cells started at different times", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);
    const repo = createGitSubjectRepo();
    const earlierDate = "2026-12-01T12:00:00.000Z";
    const laterDate = "2026-12-05T12:00:00.000Z";

    writeExperimentFile(dir, { id: "alpha", line: "review-loop", station: "draft", ...repo });
    writeCell(dir, "alpha", { version: DRAFT_VERSION, arm: "claude-haiku-5-5", startedAt: earlierDate });
    writeCell(dir, "alpha", { version: DRAFT_VERSION, arm: "claude-sonnet-5-5", startedAt: laterDate });
    await openPage(EXPERIMENTS_COLLECTION, { dir, hash: "&line=review-loop&node=draft" });
    const panel = await screen.findByRole("tabpanel", { name: "Station" });

    await userEvent.click(await within(panel).findByRole("button", { name: "Experiments · 1" }));

    expect(menuRowElements(panel, ["alpha"]).map((row) => row.textContent)).toEqual([expect.stringMatching(new RegExp(`^alpha · ${datePattern(laterDate)} · – · current$`))]);
  });
});
