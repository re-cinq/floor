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
