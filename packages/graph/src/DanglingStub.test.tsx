// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import DanglingStub from "./DanglingStub";

describe("DanglingStub", () => {
  it("puts the warning 8 px left of the bar, anchored at its end, when the line arrives from the east", () => {
    expect(warningPlacement(207)).toEqual({ x: "192", anchor: "end" });
  });

  it("puts the warning 8 px right of the bar, with no end anchor, when the line does not arrive from the east", () => {
    expect(warningPlacement(193)).toEqual({ x: "208", anchor: null });
  });
});

function warningPlacement(portX: number) {
  const node = {
    id: "review|ship|success:stub",
    x: 200,
    y: 100,
    width: 14,
    height: 14,
    ports: [{ edge: "review|ship|success", side: "in" as const, x: portX, y: 100 }],
  };
  const { container } = render(
    <svg>
      <DanglingStub node={node} />
    </svg>,
  );
  const text = container.querySelector("text");

  return { x: text?.getAttribute("x"), anchor: text?.getAttribute("text-anchor") };
}
