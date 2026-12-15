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

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const CHAR_WIDTH = 6;
const LABEL_HEIGHT = 12;

const labelBoxesOf = (container: HTMLElement): Box[] =>
  Array.from(container.querySelectorAll("g")).map((mark) => {
    const label = mark.querySelector("text");
    const across = Number(label?.getAttribute("x"));
    const down = Number(label?.getAttribute("y"));
    const width = String(label?.textContent).length * CHAR_WIDTH;
    const left = label?.getAttribute("text-anchor") === "end" ? across - width : across;

    return { left, right: left + width, top: down - LABEL_HEIGHT / 2, bottom: down + LABEL_HEIGHT / 2 };
  });

const centresOf = (container: HTMLElement) => Array.from(container.querySelectorAll("circle")).map((circle) => ({ across: Number(circle.getAttribute("cx")), down: Number(circle.getAttribute("cy")) }));
const overlap = (first: Box, second: Box) => first.left < second.right && second.left < first.right && first.top < second.bottom && second.top < first.bottom;

describe("QualityChart label placement", () => {
  it("keeps every other point's centre out of each label box for equal-quality arms at 7.4 s, 8.1 s and 30 s", () => {
    const { container } = render(<QualityChart arms={[arm("claude-haiku-5-5", 1, 7400), arm("claude-sonnet-5-5", 1, 8100), arm("far", 1, 30_000)]} colours={{}} axis="time" />);
    const boxes = labelBoxesOf(container);
    const centres = centresOf(container);
    const covered = boxes.flatMap((box, index) => centres.filter((centre, other) => other !== index && centre.across > box.left && centre.across < box.right && centre.down > box.top && centre.down < box.bottom));

    expect(covered).toEqual([]);
  });

  it("keeps the label boxes of equal-quality arms at 7.4 s, 8.1 s, 8.4 s and 30 s apart", () => {
    const { container } = render(<QualityChart arms={[arm("claude-haiku-5-5", 1, 7400), arm("claude-sonnet-5-5", 1, 8100), arm("claude-opus-5-5", 1, 8400), arm("far", 1, 30_000)]} colours={{}} axis="time" />);
    const boxes = labelBoxesOf(container);
    const touching = boxes.flatMap((box, index) => boxes.slice(index + 1).filter((other) => overlap(box, other)));

    expect(touching).toEqual([]);
  });
});

describe("QualityChart cost of $0", () => {
  it("draws no svg and says no arm has a cost yet when every arm costs $0", () => {
    const { container } = render(<QualityChart arms={[arm("free-a", 0), arm("free-b", 0)]} colours={{}} axis="cost" />);

    expect({ svgs: container.querySelectorAll("svg").length, notice: container.textContent.includes("No arm has a cost yet"), named: container.textContent.includes("Not drawn, $0: free-a, free-b") }).toEqual({ svgs: 0, notice: true, named: true });
  });

  it("draws one point for the arm at $0.1 and names the arm at $0", () => {
    const { container } = render(<QualityChart arms={[arm("free", 0), arm("paid", 0.1)]} colours={{}} axis="cost" />);

    expect({ points: container.querySelectorAll("circle").length, named: container.textContent.includes("Not drawn, $0: free") }).toEqual({ points: 1, named: true });
  });

  it("starts no tick label with $- for arms at $0 and $0.1", () => {
    const { container } = render(<QualityChart arms={[arm("free", 0), arm("paid", 0.1)]} colours={{}} axis="cost" />);
    const labels = Array.from(container.querySelectorAll("svg > text")).map((text) => String(text.textContent));

    expect(labels.filter((label) => label.startsWith("$-"))).toEqual([]);
  });

  it("keeps an arm at 0 s on the time axis and names no $0 arm", () => {
    const { container } = render(<QualityChart arms={[arm("free", 0), arm("paid", 0.1)]} colours={{}} axis="time" />);

    expect({ points: container.querySelectorAll("circle").length, named: container.textContent.includes("Not drawn, $0") }).toEqual({ points: 2, named: false });
  });
});
