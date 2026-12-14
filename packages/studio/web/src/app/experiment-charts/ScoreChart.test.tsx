// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Summary } from "@protocol";
import ScoreChart from "./ScoreChart";

const arm = (name: string, rank: number, quality: number, median: number): Summary["arms"][number] => ({
  arm: name, cells: 1, errors: 0, working: 1, success_rate: 1, judge_mean: null, quality,
  cost_usd: { p25: median, median, p75: median }, wall_ms: { p25: median, median, p75: median },
  cost_per_working_usd: median, few: false, score: 0, rank,
});

describe("ScoreChart", () => {
  it("draws three parts for each arm in rank order, summing to the arm's score", () => {
    const summary: Summary = { version: "v1", weights: { quality: 6, cost: 2, time: 2 }, judge_cost_usd: 0, arms: [arm("slow", 2, 0.5, 100), arm("fast", 1, 1, 10)] };
    const { container } = render(<ScoreChart summary={summary} colours={{}} />);
    const rects = (name: string) => Array.from(container.querySelectorAll("rect")).filter((rect) => rect.textContent.includes(name));
    const width = (name: string) => rects(name).reduce((sum, rect) => sum + Number(rect.getAttribute("width")), 0);

    expect({
      parts: [rects("fast").length, rects("slow").length],
      rankOrder: Number(rects("fast")[0].getAttribute("y")) < Number(rects("slow")[0].getAttribute("y")),
      fastIsFullScore: Math.round((width("fast") / 314) * 100) / 100,
      slowIsZero: width("slow"),
      role: container.querySelector("svg")?.getAttribute("role"),
    }).toEqual({ parts: [3, 3], rankOrder: true, fastIsFullScore: 1, slowIsZero: 0, role: "img" });
  });
});
