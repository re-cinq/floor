// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ArmSummary } from "@protocol";
import QualityChart from "./QualityChart";

const arm = (name: string, cost: number | null, median = 60_000): ArmSummary => ({
  arm: name,
  cells: 1,
  errors: 0,
  working: 1,
  success_rate: 1,
  judge_mean: null,
  quality: 1,
  cost_usd: cost === null ? null : { p25: cost, median: cost, p75: cost },
  wall_ms: { p25: median, median, p75: median },
  cost_per_working_usd: cost,
  few: false,
  score: 1,
  rank: 1,
});

const markOf = (container: HTMLElement, name: string) => Array.from(container.querySelectorAll("g")).find((mark) => mark.textContent.includes(name));
const leftOf = (container: HTMLElement, name: string) => Number(markOf(container, name)?.querySelector("circle")?.getAttribute("cx"));

describe("QualityChart", () => {
  it("puts the cheaper of two equal-quality arms further left and names the unpriced arm", () => {
    const { container } = render(<QualityChart arms={[arm("dear", 1), arm("cheap", 0.01), arm("free", null)]} colours={{ cheap: "var(--chart-arm-1)" }} axis="cost" />);

    expect({
      cheaperFurtherLeft: leftOf(container, "cheap") < leftOf(container, "dear"),
      points: container.querySelectorAll("circle").length,
      unpricedLine: container.textContent.includes("Not drawn, unpriced: free"),
      role: container.querySelector("svg")?.getAttribute("role"),
    }).toEqual({ cheaperFurtherLeft: true, points: 2, unpricedLine: true, role: "img" });
  });
});

describe("QualityChart time axis", () => {
  it("labels medians of 7.3 s and 8.1 s with different ticks that end in s, and names seconds", () => {
    const { container } = render(<QualityChart arms={[arm("fast", 1, 7300), arm("slow", 1, 8100)]} colours={{}} axis="time" />);
    const labels = Array.from(container.querySelectorAll("svg > text")).map((text) => String(text.textContent)).filter((text) => /^[\d.]+ (s|min)$/.test(text));

    expect({ distinct: new Set(labels).size === labels.length, seconds: labels.every((label) => label.endsWith(" s")), caption: container.textContent.includes("Median time per cell (seconds)") }).toEqual({ distinct: true, seconds: true, caption: true });
  });
});

describe("QualityChart time axis in minutes", () => {
  it("labels medians of 90 s and 150 s in min and names minutes", () => {
    const { container } = render(<QualityChart arms={[arm("fast", 1, 90_000), arm("slow", 1, 150_000)]} colours={{}} axis="time" />);
    const labels = Array.from(container.querySelectorAll("svg > text")).map((text) => String(text.textContent)).filter((text) => /^[\d.]+ (s|min)$/.test(text));

    expect({ some: labels.length > 0, minutes: labels.every((label) => label.endsWith(" min")), caption: container.textContent.includes("Median time per cell (minutes)") }).toEqual({ some: true, minutes: true, caption: true });
  });
});

describe("QualityChart axis title", () => {
  it("puts Quality at least 11 px above the tick 1, so the two never touch", () => {
    const { container } = render(<QualityChart arms={[arm("a", 0.1)]} colours={{}} axis="cost" />);
    const texts = Array.from(container.querySelectorAll("text"));
    const yOf = (label: string) => Number(texts.find((text) => text.textContent === label)?.getAttribute("y"));

    expect(yOf("1") - yOf("Quality") >= 11).toEqual(true);
  });
});
