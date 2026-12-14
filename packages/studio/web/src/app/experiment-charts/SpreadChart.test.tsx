// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ArmSummary, CellResult } from "@protocol";
import SpreadChart from "./SpreadChart";

const stats = (median: number) => ({ p25: median, median, p75: median });
const arm = (name: string, rank: number, priced: boolean): ArmSummary => ({
  arm: name, cells: 2, errors: 0, working: 2, success_rate: 1, judge_mean: null, quality: 1,
  ...(priced ? { cost_usd: stats(0.5) } : {}), wall_ms: stats(120000), cost_per_working_usd: priced ? 0.5 : null, few: false, score: 1, rank,
}) as ArmSummary;
const cell = (armName: string, replicate: number, state: "done" | "error", wallMs: number, costUsd?: number) =>
  ({ task: "t", arm: armName, replicate, state, wall_ms: wallMs, ...(costUsd === undefined ? {} : { cost_usd: costUsd }) }) as CellResult;

describe("SpreadChart", () => {
  // lore:validates specs/experiments#charts-spread
  it("draws a dot for each done cell, none for an error cell, and names the unpriced arm", () => {
    const arms = [arm("priced", 1, true), arm("free", 2, false)];
    const cells = [cell("priced", 1, "done", 60000, 0.4), cell("priced", 2, "done", 180000, 0.6), cell("free", 1, "done", 90000), cell("free", 2, "error", 990000, 7.77)];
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
    const { container } = render(<SpreadChart arms={[arm("free", 1, false)]} cells={[cell("free", 1, "done", 60000)]} colours={{}} />);

    expect({ svgs: container.querySelectorAll("svg").length, dots: container.querySelectorAll("circle").length, notice: container.textContent.includes("No arm has a cost yet"), finite: Array.from(container.querySelectorAll("circle")).every((dot) => Number.isFinite(Number(dot.getAttribute("cx")))) })
      .toEqual({ svgs: 1, dots: 1, notice: true, finite: true });
  });
});
