// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import RunGraphView from "./RunGraphView";
import { featurePlanningDefinition } from "./definition.fixtures";

const WAIT_FOR_LAYOUT_BEFORE_AND_AFTER_MEASURING = { timeout: 15000 };

async function drawingShapeIn(width: number, height: number) {
  measureEveryBoxAs(width, height);
  const { container } = render(<RunGraphView definition={featurePlanningDefinition} />);
  const drawing = () => container.querySelector("svg[role='img']");
  const shape = () => Number(drawing()?.getAttribute("width")) / Number(drawing()?.getAttribute("height"));

  return { shape, waitForShape: (expected: (ratio: number) => boolean) => waitFor(() => expect(expected(shape())).toBe(true), WAIT_FOR_LAYOUT_BEFORE_AND_AFTER_MEASURING) };
}

describe("RunGraphView in a measured box", { timeout: 20000 }, () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lays feature planning out wider than tall in a 1600x200 box", async () => {
    const { waitForShape } = await drawingShapeIn(1600, 200);

    await waitForShape((ratio) => ratio > 1);
  });

  it("lays feature planning out taller than wide in a 300x900 box", async () => {
    const { waitForShape } = await drawingShapeIn(300, 900);

    await waitForShape((ratio) => ratio < 1);
  });
});

function measureEveryBoxAs(width: number, height: number) {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly report: ResizeObserverCallback) {}

      observe(element: Element) {
        this.report([{ target: element, contentRect: { width, height } } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }

      disconnect() {}
    },
  );
}
