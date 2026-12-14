// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ExperimentResults as Results } from "@protocol";
import ExperimentResults from "./ExperimentResults";
import { EMPTY_COLLECTION, armSummaryOf, doneCellOf, errorCellOf, multiArmScenario, resultsOf, studioOf } from "./ExperimentResults.charts.acceptance.fixtures";

const CHART_VAR_RE = /var\(--chart-[a-z0-9-]+\)/g;

afterEach(() => window.history.replaceState(null, "", "#"));

describe("ExperimentResults charts", () => {
  it("draws all five charts below Ranking with log cost, unpriced exclusion, rank-ordered score parts, done-only spread dots, task counts, labels, and file-order CSS colours", async () => {
    const { experiment, results } = multiArmScenario();
    const { container } = renderResults(results, experiment);
    const rankingTable = (await screen.findAllByRole("table"))[0] as HTMLElement;
    const sections = allChartSectionsOf(container);

    expect({
      ...inspectRankingAndCost(rankingTable, sections.cost, sections.time),
      ...inspectScore(sections.score),
      ...inspectSpreadAndTasks(sections),
      ...inspectConsistentColours(rankingTable, sections),
    }).toEqual({
      chartsAfterRanking: true,
      allHaveAriaLabels: true,
      costChartHasTicks: true,
      costPointHasValues: true,
      haikuLeftOfSonnet: true,
      logMidpointRatio: true,
      opusExcludedFromCost: true,
      costUnpricedLine: true,
      opusPresentInTime: true,
      haikuThreeParts: 3,
      gptThreeParts: 3,
      scoreRankOrder: true,
      scoreRatioMatches: true,
      spreadUnpricedLine: true,
      opusExcludedFromCostStrip: true,
      spreadDoneDotsOnly: 14,
      spreadExcludesErrorCell: true,
      taskGridShare: true,
      taskGridError: true,
      distinctPaletteVars: 4,
      haikuSameColourInCost: true,
      opusSameColourInTime: true,
    });
  });

  it("renders no svg and throws nothing when there are no done cells", async () => {
    const emptyResults = resultsOf([], [], []);
    const { container: emptyContainer, unmount } = renderResults(emptyResults, { station: "work", arms: [{ model: "claude-haiku-5-5" }], tasks: [{ id: "t-1" }] });
    const emptyHeading = await within(emptyContainer).findByText("No results yet");
    const emptyText = emptyHeading.textContent;

    unmount();

    const errorCells = [errorCellOf({ task: "t-1", arm: "claude-haiku-5-5", replicate: 1, wallMs: 1000 })];
    const errorArms = [armSummaryOf({ arm: "claude-haiku-5-5", cells: 0, errors: 1, working: 0, quality: 0, costUsd: null, wallMs: 0, costPerWorking: null, few: true, score: 0, rank: 1 })];
    const { container: errorContainer } = renderResults(resultsOf([{ version: "v1", cells: 1, latest_at: "2026-12-12T00:00:00.000Z" }], errorCells, errorArms), { station: "work", arms: [{ model: "claude-haiku-5-5" }], tasks: [{ id: "t-1" }] });

    await within(errorContainer).findByText("0 · 1 error");

    expect({ emptyText, emptySvgs: svgListOf(emptyContainer).length, errorOnlySvgs: svgListOf(errorContainer).length }).toEqual({ emptyText: "No results yet", emptySvgs: 0, errorOnlySvgs: 0 });
  });

  it("renders all five charts with valid SVG coordinates when there is one priced done cell", async () => {
    const cells = [doneCellOf({ task: "t-1", arm: "claude-haiku-5-5", replicate: 1, costUsd: 0.5, wallMs: 60000 })];
    const arms = [armSummaryOf({ arm: "claude-haiku-5-5", cells: 1, errors: 0, working: 1, quality: 1, costUsd: 0.5, wallMs: 60000, costPerWorking: 0.5, few: true, score: 1, rank: 1 })];
    const { container } = renderResults(resultsOf([{ version: "v1", cells: 1, latest_at: "2026-12-12T00:00:00.000Z" }], cells, arms), { station: "work", arms: [{ model: "claude-haiku-5-5" }], tasks: [{ id: "t-1" }] });

    await screen.findByText("Weights: quality 6, cost 2, time 2");
    const svgs = svgListOf(container);
    const sections = allChartSectionsOf(container);

    expect({
      headingsPresent: Object.keys(sections).length,
      svgCountAtLeastFive: svgs.length >= 5,
      attrsHaveNaN: svgs.some((svg) => /NaN/.test(svg.outerHTML)),
    }).toEqual({ headingsPresent: 5, svgCountAtLeastFive: true, attrsHaveNaN: false });
  });

  it("replaces both cost charts with No arm has a cost yet when every arm is unpriced", async () => {
    const cells = [
      doneCellOf({ task: "t-1", arm: "claude-haiku-5-5", replicate: 1, wallMs: 60000 }),
      doneCellOf({ task: "t-1", arm: "claude-sonnet-5-5", replicate: 1, wallMs: 120000 }),
    ];
    const arms = [
      armSummaryOf({ arm: "claude-haiku-5-5", cells: 1, errors: 0, working: 1, quality: 1, costUsd: null, wallMs: 60000, costPerWorking: null, few: true, score: 0.8, rank: 1 }),
      armSummaryOf({ arm: "claude-sonnet-5-5", cells: 1, errors: 0, working: 1, quality: 1, costUsd: null, wallMs: 120000, costPerWorking: null, few: true, score: 0.6, rank: 2 }),
    ];
    const { container } = renderResults(resultsOf([{ version: "v1", cells: 2, latest_at: "2026-12-12T00:00:00.000Z" }], cells, arms), { station: "work", arms: [{ model: "claude-haiku-5-5" }, { model: "claude-sonnet-5-5" }], tasks: [{ id: "t-1" }] });

    await screen.findByText("Weights: quality 6, cost 2, time 2");
    const sections = allChartSectionsOf(container);
    const spreadText = sections.spread.textContent;

    expect({
      costSectionText: sections.cost.textContent,
      costSectionSvgs: svgListOf(sections.cost).length,
      spreadCostNotice: spreadText.includes("No arm has a cost yet"),
      spreadTimeSvgCount: svgListOf(sections.spread).length,
      timeSvgCount: svgListOf(sections.time).length,
    }).toEqual({
      costSectionText: expect.stringContaining("No arm has a cost yet"),
      costSectionSvgs: 0,
      spreadCostNotice: true,
      spreadTimeSvgCount: 1,
      timeSvgCount: 1,
    });
  });
});

interface ChartSections {
  cost: HTMLElement;
  time: HTMLElement;
  score: HTMLElement;
  spread: HTMLElement;
  tasks: HTMLElement;
}

function inspectRankingAndCost(rankingTable: HTMLElement, costSection: HTMLElement, timeSection: HTMLElement) {
  const costSvg = costSection.querySelector("svg") as SVGElement;
  const haikuMark = markForArm(costSvg, "claude-haiku-5-5") as Element;
  const haikuX = xPosOf(haikuMark);
  const gptX = xPosOf(markForArm(costSvg, "gpt-6") as Element);
  const sonnetX = xPosOf(markForArm(costSvg, "claude-sonnet-5-5") as Element);
  const timeSvg = timeSection.querySelector("svg") as SVGElement;

  return {
    costChartHasTicks: costSvg.querySelectorAll("text").length >= 2,
    costPointHasValues: /\d/.test(haikuMark.textContent),
    haikuLeftOfSonnet: haikuX < sonnetX,
    logMidpointRatio: Math.abs(gptX - haikuX - (sonnetX - gptX)) / Math.max(1, sonnetX - haikuX) < 0.05,
    opusExcludedFromCost: markForArm(costSvg, "claude-opus-5-5") === undefined,
    costUnpricedLine: /Not drawn, unpriced:.*claude-opus-5-5/.test(costSection.textContent),
    opusPresentInTime: markForArm(timeSvg, "claude-opus-5-5") !== undefined,
    chartsAfterRanking: [costSection, timeSection].every((section) => Boolean(rankingTable.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING)),
  };
}

function inspectScore(scoreSection: HTMLElement) {
  const scoreSvg = scoreSection.querySelector("svg") as SVGElement;
  const haikuSegments = barSegmentsForArm(scoreSvg, "claude-haiku-5-5");
  const sonnetSegments = barSegmentsForArm(scoreSvg, "claude-sonnet-5-5");
  const gptSegments = barSegmentsForArm(scoreSvg, "gpt-6");
  const haikuBar = barExtentOf(haikuSegments);
  const sonnetBar = barExtentOf(sonnetSegments);
  const gptBar = barExtentOf(gptSegments);

  return {
    haikuThreeParts: haikuSegments.length,
    gptThreeParts: gptSegments.length,
    scoreRankOrder: haikuBar.axisPos < sonnetBar.axisPos && sonnetBar.axisPos < gptBar.axisPos,
    scoreRatioMatches: Math.abs(gptBar.span / haikuBar.span - 0.47464328872) < 0.02,
  };
}

function inspectSpreadAndTasks(sections: ChartSections) {
  const chartImgs = [sections.cost, sections.time, sections.score, sections.spread, sections.tasks].flatMap((section) => Array.from(section.querySelectorAll('[role="img"]')));
  const spreadSvgs = svgListOf(sections.spread);
  const timeStripSvg = spreadSvgs[0] as SVGElement;
  const costStripSvg = spreadSvgs.at(1);
  const timeTitles = Array.from(timeStripSvg.querySelectorAll("title")).map((title) => title.textContent).join(" | ");
  const tasksText = sections.tasks.textContent;

  return {
    allHaveAriaLabels: chartImgs.length >= 5 && chartImgs.every((img) => (img.getAttribute("aria-label") ?? "").trim().length > 0),
    spreadUnpricedLine: /Not drawn, unpriced:.*claude-opus-5-5/.test(sections.spread.textContent),
    opusExcludedFromCostStrip: costStripSvg ? markForArm(costStripSvg, "claude-opus-5-5") === undefined : false,
    spreadDoneDotsOnly: timeStripSvg.querySelectorAll("circle").length,
    spreadExcludesErrorCell: !timeTitles.includes("990") && !timeTitles.includes("16.5"),
    taskGridShare: tasksText.includes("2/3"),
    taskGridError: tasksText.includes("1 error"),
  };
}

function inspectConsistentColours(rankingTable: HTMLElement, sections: ChartSections) {
  const rankingRows = within(rankingTable).getAllByRole("row").slice(1);
  const rowVarByArm = Object.fromEntries(
    ["claude-haiku-5-5", "claude-sonnet-5-5", "gpt-6", "claude-opus-5-5"].map((arm) => {
      const row = rankingRows.find((candidate) => candidate.textContent.includes(arm)) as HTMLElement;

      return [arm, chartVarsIn(row)[0]];
    }),
  );
  const costMark = markForArm(sections.cost.querySelector("svg") as SVGElement, "claude-haiku-5-5") as Element;
  const timeMark = markForArm(sections.time.querySelector("svg") as SVGElement, "claude-opus-5-5") as Element;

  return {
    distinctPaletteVars: new Set(Object.values(rowVarByArm)).size,
    haikuSameColourInCost: chartVarsIn(costMark).includes(rowVarByArm["claude-haiku-5-5"] ?? ""),
    opusSameColourInTime: chartVarsIn(timeMark).includes(rowVarByArm["claude-opus-5-5"] ?? ""),
  };
}

function allChartSectionsOf(container: HTMLElement): ChartSections {
  return {
    cost: chartSectionOf(container, /quality.*cost/i),
    time: chartSectionOf(container, /quality.*time/i),
    score: chartSectionOf(container, /score.*part/i),
    spread: chartSectionOf(container, /spread/i),
    tasks: chartSectionOf(container, /results per task/i),
  };
}

function chartSectionOf(container: HTMLElement, headingPattern: RegExp): HTMLElement {
  const headings = Array.from(container.querySelectorAll("h1, h2, h3, h4, h5, h6"));
  const heading = headings.find((element) => headingPattern.test(element.textContent));

  if (!heading) throw new Error(`Missing chart heading matching ${String(headingPattern)}`);
  const section = heading.closest("section, figure") ?? heading.parentElement;

  if (!section) throw new Error(`Missing container around heading ${heading.textContent}`);

  return section as HTMLElement;
}

function svgListOf(root: Element): SVGElement[] {
  return Array.from(root.querySelectorAll("svg"));
}

function chartVarsIn(element: Element): string[] {
  const nodes = [element, ...Array.from(element.querySelectorAll("*"))];
  const values = nodes.flatMap((node) => ["fill", "stroke", "style"].map((attr) => node.getAttribute(attr) ?? ""));

  return [...new Set(values.flatMap((value) => Array.from(value.matchAll(CHART_VAR_RE), (match) => match[0])))];
}

function markForArm(chartRoot: Element, arm: string): Element | undefined {
  const matched = Array.from(chartRoot.querySelectorAll("title")).find((title) => title.textContent.includes(arm));

  return matched?.parentElement ?? undefined;
}

function xPosOf(mark: Element): number {
  const direct = directXAttrOf(mark);

  if (direct !== null) return Number(direct);
  const translated = (mark.getAttribute("transform") ?? "").match(/translate\(\s*([+-]?\d*\.?\d+)/);

  if (translated) return Number(translated[1]);
  throw new Error(`Could not read x coordinate from <${mark.tagName}>`);
}

function directXAttrOf(mark: Element): string | null {
  const circle = mark.querySelector("circle");

  return mark.getAttribute("cx") ?? circle?.getAttribute("cx") ?? mark.getAttribute("x");
}

function barSegmentsForArm(svg: Element, arm: string): Element[] {
  const titles = Array.from(svg.querySelectorAll("title")).filter((title) => title.textContent.includes(arm));

  return titles.flatMap((title): Element[] => {
    const parent = title.parentElement;

    if (!parent) return [];

    return parent.tagName.toLowerCase() === "rect" ? [parent] : Array.from(parent.querySelectorAll("rect"));
  });
}

function barExtentOf(segments: Element[]): { span: number; axisPos: number } {
  const topCoords = segments.map((rect) => Number(rect.getAttribute("y") ?? "0"));
  const leftCoords = segments.map((rect) => Number(rect.getAttribute("x") ?? "0"));
  const horizontal = topCoords.every((coord) => coord === topCoords[0]);
  const sizeAttr = horizontal ? "width" : "height";

  return {
    span: segments.reduce((sum, rect) => sum + Number(rect.getAttribute(sizeAttr) ?? "0"), 0),
    axisPos: horizontal ? topCoords[0] : leftCoords[0],
  };
}

function renderResults(results: Results, experiment: Record<string, unknown>) {
  return render(<ExperimentResults studio={studioOf(results, experiment)} experimentId="alpha" stamp={{ collection: EMPTY_COLLECTION, saves: 0, cells: undefined }} />);
}
