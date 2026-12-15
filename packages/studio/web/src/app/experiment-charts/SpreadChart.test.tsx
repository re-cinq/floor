// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ArmSummary, CellResult } from "@protocol";
import SpreadChart from "./SpreadChart";

const stats = (median: number) => ({ p25: median, median, p75: median });
const base = { cells: 2, errors: 0, working: 2, success_rate: 1, judge_mean: null, quality: 1, wall_ms: stats(120000), few: false, score: 1 };
const pricedArm = (name: string, rank: number): ArmSummary => ({ ...base, arm: name, rank, cost_usd: stats(0.5), cost_per_working_usd: 0.5 });
const unpricedArm = (name: string, rank: number): ArmSummary => ({ ...base, arm: name, rank, cost_usd: null, cost_per_working_usd: null });
const doneCell = (arm: string, replicate: number, wallMs: number, costUsd?: number) =>
  ({ task: "t", arm, replicate, state: "done", wall_ms: wallMs, ...(costUsd === undefined ? {} : { cost_usd: costUsd }) }) as CellResult;
const errorCell = (arm: string, replicate: number) => ({ task: "t", arm, replicate, state: "error", wall_ms: 990000, cost_usd: 7.77 }) as CellResult;

describe("SpreadChart", () => {
  it("draws a dot for each done cell, none for an error cell, and names the unpriced arm", () => {
    const arms = [pricedArm("priced", 1), unpricedArm("free", 2)];
    const cells = [doneCell("priced", 1, 60000, 0.4), doneCell("priced", 2, 180000, 0.6), doneCell("free", 1, 90000), errorCell("free", 2)];
    const { container } = render(<SpreadChart arms={arms} cells={cells} colours={{ priced: "var(--chart-1)" }} />);
    const [time, cost] = Array.from(container.querySelectorAll("svg"));

    expect({
      heading: container.querySelector("h3")?.textContent,
      timeDots: time.querySelectorAll("circle").length,
      costDots: cost.querySelectorAll("circle").length,
      errorDrawn: container.innerHTML.includes("990") || container.innerHTML.includes("16.5"),
      freeInCost: cost.textContent.includes("free"),
      unpriced: container.textContent.includes("Not drawn, unpriced: free"),
      roles: [time.getAttribute("role"), cost.getAttribute("role")],
      dotColour: time.querySelector("circle")?.getAttribute("fill"),
    }).toEqual({ heading: "Spread across replicates", timeDots: 3, costDots: 2, errorDrawn: false, freeInCost: false, unpriced: true, roles: ["img", "img"], dotColour: "var(--chart-1)" });
  });

  it("replaces the cost strip when no arm has a cost, and draws one done cell", () => {
    const { container } = render(<SpreadChart arms={[unpricedArm("free", 1)]} cells={[doneCell("free", 1, 60000)]} colours={{}} />);

    expect({ svgs: container.querySelectorAll("svg").length, dots: container.querySelectorAll("circle").length, notice: container.textContent.includes("No arm has a cost yet"), finite: Array.from(container.querySelectorAll("circle")).every((dot) => Number.isFinite(Number(dot.getAttribute("cx")))) })
      .toEqual({ svgs: 1, dots: 1, notice: true, finite: true });
  });

  it("draws no strip and throws nothing when no arm has a done cell to plot", () => {
    const { container } = render(<SpreadChart arms={[]} cells={[doneCell("ghost", 1, 60000)]} colours={{}} />);

    expect(container.querySelectorAll("svg").length).toBe(0);
  });
});

describe("SpreadChart time axis", () => {
  const secondsArm = (name: string, seconds: number): ArmSummary => ({ ...pricedArm(name, 1), wall_ms: stats(seconds * 1000) });
  const tickLabelsOf = (container: HTMLElement) => Array.from(container.querySelector("svg")?.querySelectorAll("text") ?? []).map((text) => String(text.textContent)).filter((text) => /^[\d.]+ (s|min)$/.test(text));

  it("labels medians of 7.3 s and 8.1 s with different ticks that end in s", () => {
    const arms = [secondsArm("fast", 7.3), { ...secondsArm("slow", 8.1), rank: 2 }];
    const cells = [doneCell("fast", 1, 7300, 0.4), doneCell("slow", 1, 8100, 0.4)];
    const { container } = render(<SpreadChart arms={arms} cells={cells} colours={{}} />);
    const labels = tickLabelsOf(container);

    expect({ distinct: new Set(labels).size === labels.length, seconds: labels.every((label) => label.endsWith(" s")), caption: container.textContent.includes("Time per cell (seconds)") }).toEqual({ distinct: true, seconds: true, caption: true });
  });

  it("labels medians of 2 minutes in minutes", () => {
    const { container } = render(<SpreadChart arms={[pricedArm("a", 1)]} cells={[doneCell("a", 1, 120_000, 0.4)]} colours={{}} />);

    expect({ minutes: tickLabelsOf(container).every((label) => label.endsWith(" min")), caption: container.textContent.includes("Time per cell (minutes)") }).toEqual({ minutes: true, caption: true });
  });
});

describe("SpreadChart cost of $0", () => {
  const freeArm = (name: string, rank: number): ArmSummary => ({ ...pricedArm(name, rank), cost_usd: stats(0), cost_per_working_usd: 0 });

  it("replaces the cost strip and names the arm when every arm costs $0", () => {
    const { container } = render(<SpreadChart arms={[freeArm("free", 1)]} cells={[doneCell("free", 1, 60000, 0)]} colours={{}} />);

    expect({ svgs: container.querySelectorAll("svg").length, notice: container.textContent.includes("No arm has a cost yet"), named: container.textContent.includes("Not drawn, $0: free") }).toEqual({ svgs: 1, notice: true, named: true });
  });

  it("draws the cost dots of the arm at $0.5 only, names the arm at $0, and prints no tick starting with $-", () => {
    const cells = [doneCell("free", 1, 60000, 0), doneCell("priced", 1, 60000, 0.5)];
    const { container } = render(<SpreadChart arms={[freeArm("free", 1), pricedArm("priced", 2)]} cells={cells} colours={{}} />);
    const cost = container.querySelectorAll("svg")[1]!;
    const labels = Array.from(cost.querySelectorAll("text")).map((text) => String(text.textContent));

    expect({ dots: cost.querySelectorAll("circle").length, named: container.textContent.includes("Not drawn, $0: free"), negative: labels.filter((label) => label.startsWith("$-")) }).toEqual({ dots: 1, named: true, negative: [] });
  });

  it("leaves a $0 cell of an arm with a priced median out of its cost row", () => {
    const arm = pricedArm("mixed", 1);
    const { container } = render(<SpreadChart arms={[arm]} cells={[doneCell("mixed", 1, 60000, 0), doneCell("mixed", 2, 60000, 0.5)]} colours={{}} />);
    const [, cost] = Array.from(container.querySelectorAll("svg"));

    expect(cost!.querySelectorAll("circle").length).toEqual(1);
  });
});
