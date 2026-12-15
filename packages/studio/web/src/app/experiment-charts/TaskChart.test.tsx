// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { CellResult } from "@protocol";
import TaskChart from "./TaskChart";

const cellOf = (task: string, arm: string, rest: Partial<CellResult>) => ({ task, arm, replicate: 1, wall_ms: 1, ...rest }) as CellResult;
const worked = (task: string, arm: string) => cellOf(task, arm, { state: "done", outcome_matches: true });
const failed = (task: string, arm: string) => cellOf(task, arm, { state: "done", outcome_matches: false });
const errored = (task: string, arm: string) => cellOf(task, arm, { state: "error" });

describe("TaskChart", () => {
  it("reads working/cells for each task and arm, and counts an error cell under its square", () => {
    const cells = [worked("t-1", "alpha"), worked("t-1", "alpha"), failed("t-1", "alpha"), worked("t-1", "beta"), errored("t-1", "beta"), worked("t-2", "alpha")];
    const { container } = render(<TaskChart arms={["alpha", "beta"]} cells={cells} colours={{ alpha: "var(--chart-arm-1)", beta: "var(--chart-arm-2)" }} />);
    const svg = container.querySelector("svg");
    const texts = Array.from(container.querySelectorAll("text")).map((text) => String(text.textContent));

    expect({
      heading: container.querySelector("h3")?.textContent,
      role: svg?.getAttribute("role"),
      labelled: svg?.hasAttribute("aria-label"),
      squares: container.querySelectorAll("rect").length,
      shares: texts.filter((text) => /^\d\/\d$/.test(text)),
      errors: texts.filter((text) => /error/.test(text)),
      firstTitle: container.querySelector("rect title")?.textContent,
    }).toEqual({ heading: "Results per task", role: "img", labelled: true, squares: 4, shares: ["2/3", "1/2", "1/1", "0/0"], errors: ["1 error"], firstTitle: "t-1, alpha: 2/3 working" });
  });
});

describe("TaskChart column width", () => {
  const LONG_ARMS = ["claude-haiku-5-5", "claude-sonnet-5-5"];
  const CHARACTER_WIDTH = 6;
  const render16 = () => render(<TaskChart arms={LONG_ARMS} cells={[worked("t-1", LONG_ARMS[0]!), worked("t-1", LONG_ARMS[1]!)]} colours={{}} />).container;

  it("keeps the centres of two 16-character arm labels at least 96 pixels apart and widens the svg to hold them", () => {
    const container = render16();
    const [first, second] = LONG_ARMS.map((arm) => Array.from(container.querySelectorAll("text")).find((text) => text.textContent === arm));
    const apart = Number(second?.getAttribute("x")) - Number(first?.getAttribute("x"));
    const viewBoxWidth = Number(container.querySelector("svg")?.getAttribute("width"));

    expect({ apart: apart >= 16 * CHARACTER_WIDTH, widened: viewBoxWidth >= 90 + 2 * 16 * CHARACTER_WIDTH }).toEqual({ apart: true, widened: true });
  });

  it("makes the left margin hold a 30-character task id", () => {
    const task = "a-task-id-of-thirty-characters";
    const { container } = render(<TaskChart arms={["alpha"]} cells={[worked(task, "alpha")]} colours={{}} />);
    const label = Array.from(container.querySelectorAll("text")).find((text) => text.textContent === task);

    expect(Number(label?.getAttribute("x"))).toBeGreaterThanOrEqual(task.length * CHARACTER_WIDTH);
  });
});
