// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ArmSummary, CellResult, Summary } from "@protocol";
import QualityChart from "./QualityChart";
import ScoreChart from "./ScoreChart";
import SpreadChart from "./SpreadChart";
import TaskChart from "./TaskChart";

const stats = (median: number) => ({ p25: median, median, p75: median });
const arm = (name: string, rank: number): ArmSummary => ({ arm: name, cells: 1, errors: 0, working: 1, success_rate: 1, judge_mean: null, quality: 1, wall_ms: stats(120_000), few: false, score: 1, rank, cost_usd: stats(0.5), cost_per_working_usd: 0.5 });
const cell = (armName: string) => ({ task: "t-1", arm: armName, replicate: 1, state: "done", wall_ms: 120_000, cost_usd: 0.5, outcome_matches: true }) as CellResult;
const ARMS = [arm("alpha", 1), arm("beta", 2)];
const CELLS = [cell("alpha"), cell("beta")];
const SUMMARY: Summary = { version: "v1", weights: { quality: 6, cost: 2, time: 2 }, arms: ARMS, judge_cost_usd: 0 };

const sizesOf = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("svg")).map((svg) => {
    const [, , width, height] = String(svg.getAttribute("viewBox")).split(" ");

    return { width: svg.getAttribute("width"), height: svg.getAttribute("height"), viewBox: { width, height }, style: svg.getAttribute("style") };
  });

describe("chart svg size", () => {
  it.each([
    ["QualityChart on cost", <QualityChart key="c" arms={ARMS} colours={{}} axis="cost" />, 1],
    ["QualityChart on time", <QualityChart key="t" arms={ARMS} colours={{}} axis="time" />, 1],
    ["ScoreChart", <ScoreChart key="s" summary={SUMMARY} colours={{}} />, 1],
    ["SpreadChart", <SpreadChart key="p" arms={ARMS} cells={CELLS} colours={{}} />, 2],
    ["TaskChart", <TaskChart key="k" arms={["alpha", "beta"]} cells={CELLS} colours={{}} />, 1],
  ])("%s draws each svg at its viewBox size and lets it shrink", (name, chart, count) => {
    const { container } = render(chart);
    const sizes = sizesOf(container);

    expect(sizes.map((size) => ({ ...size, viewBox: undefined, width: size.width === size.viewBox.width, height: size.height === size.viewBox.height }))).toEqual(Array(count).fill({ width: true, height: true, viewBox: undefined, style: "max-width: 100%; height: auto;" }));
  });
});
