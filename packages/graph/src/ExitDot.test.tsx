// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import ExitDot from "./ExitDot";

describe("ExitDot", () => {
  it("joins the two lines' ports of row 0's end with a bar from y 170 to 230", () => {
    const node = {
      id: "row:0:exit",
      x: 500,
      y: 200,
      width: 14,
      height: 120,
      ports: [
        { edge: "review|done|changes_requested", side: "in" as const, x: 489, y: 170 },
        { edge: "review|done|failed", side: "in" as const, x: 489, y: 230 },
      ],
    };
    const { container } = render(
      <svg>
        <ExitDot node={node} exit="done" />
      </svg>,
    );
    const joiner = container.querySelector("line");

    expect({ x1: joiner?.getAttribute("x1"), x2: joiner?.getAttribute("x2"), y1: joiner?.getAttribute("y1"), y2: joiner?.getAttribute("y2") }).toEqual({ x1: "500", x2: "500", y1: "170", y2: "230" });
  });
});
