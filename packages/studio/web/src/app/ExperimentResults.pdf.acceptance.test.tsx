// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CellResult, ExperimentResults as Results } from "@protocol";
import ExperimentResults from "./ExperimentResults";
import { collectionOnDisk } from "../../../src/backend/studio.fixtures";
import { closeStudios, openPage } from "./app-page.fixtures";
import { cleanScratchRepos, createGitSubjectRepo, EXPERIMENTS_COLLECTION, writeExperimentFile } from "./experiments-acceptance.fixtures";
import { EMPTY_COLLECTION, armSummaryOf, doneCellOf, errorCellOf, resultsOf, studioOf } from "./ExperimentResults.charts.acceptance.fixtures";
import {
  CHART_COUNT,
  DONE_CELL_COUNT,
  ERROR_COUNT,
  REF_SHA_ONE,
  SHA_PREFIX_LENGTH,
  SIXTY_CELLS,
  START_SHA_ONE,
  START_SHA_TWO,
  TWENTY_TASKS,
  WEIGHT_COST,
  WEIGHT_QUALITY,
  WEIGHT_TIME,
  chartAvoidsBreak,
  findCellsTable,
  findRankingTable,
  findReportHeader,
  hasPrintBreakAvoid,
  hasPrintDisplay,
  hasQuietStyle,
  isHiddenInPrint,
  isHiddenInRules,
  isShownInPrint,
  loadBuiltStylesheets,
  precedes,
  renderShellWithOpenedCell,
  reportHeaderScenario,
  tablesBeforeRanking,
} from "./ExperimentResults.pdf.acceptance.fixtures";

const FIXED_NOW_ISO = "2026-12-14T15:30:00.000Z";
const FIXED_YEAR = "2026";

afterEach(async () => {
  await closeStudios();
  cleanScratchRepos();
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "#");
});

describe("ExperimentResults PDF export", () => {
  it("prints when clicking Export PDF, and disables Export PDF with Nothing to export yet when no cell is done", async () => {
    let printCalls = 0;

    vi.spyOn(window, "print").mockImplementation(() => {
      printCalls += 1;
    });
    const doneCells = [doneCellOf({ task: "t-1", arm: "claude-haiku-5-5", replicate: 1, costUsd: 0.1, wallMs: 5000 })];
    const doneArms = [armSummaryOf({ arm: "claude-haiku-5-5", cells: 1, errors: 0, working: 1, quality: 1, costUsd: 0.1, wallMs: 5000, costPerWorking: 0.1, few: true, score: 1, rank: 1 })];
    const doneResults = resultsOf([{ version: "v1", cells: 1, latest_at: "2026-12-12T00:00:00.000Z" }], doneCells, doneArms);
    const { unmount } = renderResults(doneResults, { id: "alpha", line: "flow", station: "work", arms: [{ model: "claude-haiku-5-5" }], tasks: [{ id: "t-1", start_sha: START_SHA_ONE }] });
    const enabledButton = (await screen.findByRole("button", { name: "Export PDF" })) as HTMLButtonElement;

    await userEvent.click(enabledButton);
    unmount();

    const errorCells = [errorCellOf({ task: "t-1", arm: "claude-haiku-5-5", replicate: 1, wallMs: 1000 })];
    const errorArms = [armSummaryOf({ arm: "claude-haiku-5-5", cells: 0, errors: 1, working: 0, quality: 0, costUsd: null, wallMs: 0, costPerWorking: null, few: true, score: 0, rank: 1 })];
    const errorResults = resultsOf([{ version: "v1", cells: 1, latest_at: "2026-12-12T00:00:00.000Z" }], errorCells, errorArms);

    renderResults(errorResults, { id: "alpha", line: "flow", station: "work", arms: [{ model: "claude-haiku-5-5" }], tasks: [{ id: "t-1", start_sha: START_SHA_ONE }] });
    const blockedButton = (await screen.findByRole("button", { name: "Export PDF" })) as HTMLButtonElement;
    const versionSelect = screen.getByRole("combobox", { name: /version/i });

    expect({
      isBesideVersion: blockedButton.parentElement === versionSelect.closest("div") && precedes(versionSelect, blockedButton),
      hasQuietStyleWhenEnabled: hasQuietStyle(enabledButton),
      hasQuietStyleWhenDisabled: hasQuietStyle(blockedButton),
      enabledBeforeClick: !enabledButton.disabled,
      printCalls,
      blockedState: blockedButton.disabled,
      blockedTitle: blockedButton.getAttribute("title"),
    }).toEqual({
      isBesideVersion: true,
      hasQuietStyleWhenEnabled: true,
      hasQuietStyleWhenDisabled: true,
      enabledBeforeClick: true,
      printCalls: 1,
      blockedState: true,
      blockedTitle: "Nothing to export yet",
    });
  });

  it("renders ReportHeader with metadata, older vs current status, print date/time, weights, counts, and fingerprint table with 12-char SHAs", async () => {
    vi.useFakeTimers({ now: new Date(FIXED_NOW_ISO), shouldAdvanceTime: true });
    const scenario = reportHeaderScenario();
    const { olderText, fingerprintText, fingerprintTableCount, orderValid } = await readOlderReport(scenario);
    const { container: currentContainer } = renderResults(scenario.currentResults, scenario.experiment);

    await screen.findByText(`Weights: quality ${WEIGHT_QUALITY}, cost ${WEIGHT_COST}, time ${WEIGHT_TIME}`);
    const currentText = findReportHeader(currentContainer).textContent;

    expect({
      ...inspectMetadata(olderText, currentText),
      ...inspectArmsFingerprint(fingerprintText),
      ...inspectTasksFingerprint(fingerprintText),
      fingerprintTableCountAtLeastOne: fingerprintTableCount >= 1,
      orderValid,
    }).toEqual({
      hasExperimentId: true,
      hasLine: true,
      hasStation: true,
      hasVersion: true,
      hasOlderLabel: true,
      hasCurrentLabelOnCurrent: true,
      hasPrintYearAndTime: true,
      hasWeights: true,
      hasCellCount: true,
      hasErrorCount: true,
      fingerprintTableCountAtLeastOne: true,
      hasHaikuCliVersions: true,
      hasGptEffortAndCli: true,
      hasShortShas: true,
      omitsFullShas: true,
      orderValid: true,
    });
  });

  it("hides sidebar, breadcrumbs, tabs, buttons, dropdowns, and open cell panel in @media print while showing ReportHeader", async () => {
    const { container } = await renderShellWithOpenedCell();
    const judgeHeading = await screen.findByRole("heading", { name: /judge of/i });
    const judgeSection = judgeHeading.closest("section") ?? judgeHeading;
    const sheets = await loadBuiltStylesheets();
    const tablist = screen.getByRole("tablist");
    const reportHeader = findReportHeader(container);

    expect({
      sidebarHiddenInPrint: isHiddenInPrint(screen.getByRole("complementary", { name: "Collection" }), container, sheets),
      breadcrumbsHiddenInPrint: isHiddenInPrint(screen.getByRole("navigation", { name: "Breadcrumbs" }), container, sheets),
      tablistHiddenInPrint: isHiddenInPrint(tablist, container, sheets),
      tabButtonHiddenInPrint: isHiddenInPrint(within(tablist).getByRole("tab", { name: "Results" }), container, sheets),
      exportButtonHiddenInPrint: isHiddenInPrint(screen.getByRole("button", { name: "Export PDF" }), container, sheets),
      judgeButtonHiddenInPrint: isHiddenInPrint(within(judgeSection).getByRole("button", { name: "Judge again" }), container, sheets),
      versionSelectHiddenInPrint: isHiddenInPrint(screen.getByRole("combobox", { name: /version/i }), container, sheets),
      openCellPanelHiddenInPrint: isHiddenInPrint(judgeSection, container, sheets),
      producedHiddenInPrint: isHiddenInPrint(await screen.findByRole("region", { name: "Produced" }), container, sheets),
      reportHeaderHiddenOnScreen: isHiddenInRules(reportHeader, container, sheets.screen),
      reportHeaderShownInPrint: isShownInPrint(reportHeader, sheets),
      rankingVisibleInPrint: !isHiddenInPrint(findRankingTable(container), container, sheets),
      cellsVisibleInPrint: !isHiddenInPrint(findCellsTable(container), container, sheets),
    }).toEqual({
      sidebarHiddenInPrint: true,
      breadcrumbsHiddenInPrint: true,
      tablistHiddenInPrint: true,
      tabButtonHiddenInPrint: true,
      exportButtonHiddenInPrint: true,
      judgeButtonHiddenInPrint: true,
      versionSelectHiddenInPrint: true,
      openCellPanelHiddenInPrint: true,
      producedHiddenInPrint: true,
      reportHeaderHiddenOnScreen: true,
      reportHeaderShownInPrint: true,
      rankingVisibleInPrint: true,
      cellsVisibleInPrint: true,
    });
  });

  it("hides the screen heading of experiment draft-models in print, so the id shows once in the report header", async () => {
    const dir = collectionOnDisk(EXPERIMENTS_COLLECTION);

    writeExperimentFile(dir, { id: "draft-models", ...createGitSubjectRepo() });
    await openPage(EXPERIMENTS_COLLECTION, { dir });
    await userEvent.click(await within(await screen.findByRole("navigation", { name: "Experiments" })).findByText("draft-models"));
    const heading = await screen.findByRole("heading", { name: "draft-models", level: 2 });

    expect(isHiddenInPrint(heading, document.body, await loadBuiltStylesheets())).toEqual(true);
  });

  it("sets break-inside: avoid on table rows, charts, and ReportHeader, and display: table-header-group on thead in @media print", async () => {
    const { container } = await renderShellWithOpenedCell();
    const sheets = await loadBuiltStylesheets();
    const rankingTable = findRankingTable(container);
    const cellsTable = findCellsTable(container);
    const chartSvgs = Array.from(container.querySelectorAll("svg[role='img']"));

    expect({
      chartSectionCount: new Set(chartSvgs.flatMap((svg) => svg.closest("section") ?? [])).size,
      rankingRowAvoidsBreak: hasPrintBreakAvoid(within(rankingTable).getAllByRole("row")[1] as HTMLElement, sheets.print),
      cellRowAvoidsBreak: hasPrintBreakAvoid(within(cellsTable).getAllByRole("row")[1] as HTMLElement, sheets.print),
      chartsAvoidBreak: chartSvgs.length >= CHART_COUNT && chartSvgs.every((svg) => chartAvoidsBreak(svg, sheets.print)),
      reportHeaderAvoidsBreak: hasPrintBreakAvoid(findReportHeader(container), sheets.print),
      rankingTheadRepeats: hasPrintDisplay(rankingTable.querySelector("thead") as HTMLElement, sheets.print, "table-header-group"),
      cellsTheadRepeats: hasPrintDisplay(cellsTable.querySelector("thead") as HTMLElement, sheets.print, "table-header-group"),
    }).toEqual({
      chartSectionCount: CHART_COUNT,
      rankingRowAvoidsBreak: true,
      cellRowAvoidsBreak: true,
      chartsAvoidBreak: true,
      reportHeaderAvoidsBreak: true,
      rankingTheadRepeats: true,
      cellsTheadRepeats: true,
    });
  });

  it("renders all 60 cells in the printable cells table without dropping or truncating rows", async () => {
    const models = ["claude-haiku-5-5", "claude-sonnet-5-5", "gpt-6"];
    const tasks = [...Array(TWENTY_TASKS).keys()].map((index) => ({ id: `t-${index + 1}`, start_sha: START_SHA_ONE }));
    const cells: CellResult[] = tasks.flatMap((task) =>
      models.map((arm) => doneCellOf({ task: task.id, arm, replicate: 1, costUsd: 0.1, wallMs: 1000 })),
    );
    const arms = models.map((arm, index) =>
      armSummaryOf({ arm, cells: TWENTY_TASKS, errors: 0, working: TWENTY_TASKS, quality: 1, costUsd: 0.1, wallMs: 1000, costPerWorking: 0.1, few: false, score: 1, rank: index + 1 }),
    );
    const results = resultsOf([{ version: "v1", cells: SIXTY_CELLS, latest_at: "2026-12-12T00:00:00.000Z" }], cells, arms);
    const { container } = renderResults(results, { id: "alpha", line: "flow", station: "work", arms: models.map((model) => ({ model })), tasks });

    await screen.findByText("Weights: quality 6, cost 2, time 2");
    const bodyRows = within(findCellsTable(container)).getAllByRole("row").slice(1);
    const firstRow = bodyRows[0];
    const lastRow = bodyRows[SIXTY_CELLS - 1];

    expect({
      renderedRows: bodyRows.length,
      firstRowTask: firstRow.textContent.includes("t-1"),
      lastRowTask: lastRow.textContent.includes(`t-${TWENTY_TASKS}`),
      headerCountsSixty: /\b60\s+cells\b/i.test(findReportHeader(container).textContent),
    }).toEqual({
      renderedRows: SIXTY_CELLS,
      firstRowTask: true,
      lastRowTask: true,
      headerCountsSixty: true,
    });
  });

  it("omits error count when zero errors exist and renders dashes for unset effort, CLI versions, and commit SHAs", async () => {
    const results = resultsOf([{ version: "v1", cells: 0, latest_at: "2026-12-12T00:00:00.000Z" }], [], []);
    const { container } = renderResults(results, {
      id: "alpha",
      line: "flow",
      station: "work",
      arms: [{ model: "claude-haiku-5-5" }],
      tasks: [{ id: "t-1", start_sha: START_SHA_ONE }, { id: "t-2" }],
    });

    await screen.findByText("Line flow, station work");
    const reportHeader = findReportHeader(container);
    const [armsTable, tasksTable] = tablesBeforeRanking(container);

    expect({
      countsLine: Array.from(reportHeader.querySelectorAll("p"), (paragraph) => paragraph.textContent).at(-1),
      hasErrorText: /error/i.test(reportHeader.textContent),
      armCells: Array.from(armsTable.querySelectorAll("td"), (cell) => cell.textContent),
      taskCells: Array.from(tasksTable.querySelectorAll("td"), (cell) => cell.textContent),
    }).toEqual({
      countsLine: "0 cells",
      hasErrorText: false,
      armCells: ["claude-haiku-5-5", "–", "–"],
      taskCells: ["t-1", START_SHA_ONE.slice(0, SHA_PREFIX_LENGTH), "–", "t-2", "–", "–"],
    });
  });
});

function renderResults(results: Results, experiment: Record<string, unknown>) {
  return render(<ExperimentResults studio={studioOf(results, experiment)} experimentId="alpha" stamp={{ collection: EMPTY_COLLECTION, saves: 0, cells: undefined }} />);
}

async function readOlderReport(scenario: ReturnType<typeof reportHeaderScenario>) {
  const { container, unmount } = renderResults(scenario.olderResults, scenario.experiment);

  await screen.findByText(`Weights: quality ${WEIGHT_QUALITY}, cost ${WEIGHT_COST}, time ${WEIGHT_TIME}`);
  const olderHeader = findReportHeader(container);
  const rankingTable = findRankingTable(container);
  const cellsTable = findCellsTable(container);
  const fingerprintTables = tablesBeforeRanking(container);
  const result = {
    olderText: olderHeader.textContent,
    fingerprintText: fingerprintTables.map((table) => table.textContent).join(" | "),
    fingerprintTableCount: fingerprintTables.length,
    orderValid: precedes(olderHeader, rankingTable) && precedes(rankingTable, cellsTable),
  };

  unmount();

  return result;
}

function inspectMetadata(olderText: string, currentText: string) {
  return {
    hasExperimentId: olderText.includes("alpha"),
    hasLine: olderText.includes("flow"),
    hasStation: olderText.includes("work"),
    hasVersion: olderText.includes("v1"),
    hasOlderLabel: /\bolder version\b/i.test(olderText),
    hasCurrentLabelOnCurrent: /\bcurrent\b/i.test(currentText) && !/\bolder version\b/i.test(currentText),
    hasPrintYearAndTime: olderText.includes(FIXED_YEAR) && /\d{1,2}:\d{2}/.test(olderText),
    hasWeights: /quality[^0-9]*7/i.test(olderText) && /cost[^0-9]*3/i.test(olderText) && /time[^0-9]*5/i.test(olderText),
    hasCellCount: new RegExp(`\\b(${DONE_CELL_COUNT}|${DONE_CELL_COUNT + ERROR_COUNT})\\s+cells?\\b`, "i").test(olderText),
    hasErrorCount: /\b1\s+errors?\b/i.test(olderText),
  };
}

function inspectArmsFingerprint(fingerprintText: string) {
  return {
    hasHaikuCliVersions: fingerprintText.includes("claude-haiku-5-5") && fingerprintText.includes("2.1.0") && fingerprintText.includes("2.1.1"),
    hasGptEffortAndCli: fingerprintText.includes("gpt-6") && fingerprintText.includes("high") && fingerprintText.includes("0.9.3"),
  };
}

function inspectTasksFingerprint(fingerprintText: string) {
  return {
    hasShortShas: fingerprintText.includes(START_SHA_ONE.slice(0, SHA_PREFIX_LENGTH)) && fingerprintText.includes(REF_SHA_ONE.slice(0, SHA_PREFIX_LENGTH)) && fingerprintText.includes(START_SHA_TWO.slice(0, SHA_PREFIX_LENGTH)),
    omitsFullShas: !fingerprintText.includes(START_SHA_ONE) && !fingerprintText.includes(REF_SHA_ONE) && !fingerprintText.includes(START_SHA_TWO),
  };
}
