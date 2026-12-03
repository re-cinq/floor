// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import RunGraphView from "./RunGraphView";
import { layoutWithElk } from "./elk-layout";
import { fitView } from "./run-graph-geometry";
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

describe("RunGraphView fitted to its width", { timeout: 20000 }, () => {
  afterEach(() => vi.unstubAllGlobals());

  it("makes the canvas as tall as the drawing it holds", async () => {
    const { container, drawingHeight } = await drawnToWidth(1200);

    await waitFor(() => expect(canvasHeightOf(container)).toBeCloseTo(drawingHeight(), 1), WAIT_FOR_LAYOUT_BEFORE_AND_AFTER_MEASURING);
  });

  it("draws feature planning taller in a 600 px wide canvas than in a 3000 px wide one", async () => {
    const narrow = await drawnToWidth(600);
    const narrowHeight = narrow.drawingHeight();
    narrow.unmount();
    const wide = await drawnToWidth(3000);

    expect(narrowHeight).toBeGreaterThan(wide.drawingHeight());
  });

  it("draws feature planning 5 columns to a row, its canvas as tall as the drawing, where the canvas cannot be measured", async () => {
    const unmeasuredHeight = fitView((await layoutWithElk(featurePlanningDefinition)).contentBox).height;
    const { container } = render(<RunGraphView definition={featurePlanningDefinition} fit="width" />);

    await waitFor(() => expect(canvasHeightOf(container)).toBeCloseTo(unmeasuredHeight, 1), WAIT_FOR_LAYOUT_BEFORE_AND_AFTER_MEASURING);
  });

  it("leaves the canvas's height to its box when fitted to the box", async () => {
    measureEveryBoxAs(1200, 400);
    const { container } = render(<RunGraphView definition={featurePlanningDefinition} />);

    await waitFor(
      () => expect({ drawn: container.querySelector("svg[role='img']") !== null, canvasHeight: canvasHeightOf(container) }).toEqual({ drawn: true, canvasHeight: undefined }),
      WAIT_FOR_LAYOUT_BEFORE_AND_AFTER_MEASURING,
    );
  });
});

async function drawnToWidth(width: number) {
  measureEveryBoxAs(width, 100);
  const { container, unmount } = render(<RunGraphView definition={featurePlanningDefinition} fit="width" />);
  const drawingHeight = () => Number(container.querySelector("svg[role='img']")?.getAttribute("height"));
  await waitFor(() => expect(drawingHeight()).toBeGreaterThan(0), WAIT_FOR_LAYOUT_BEFORE_AND_AFTER_MEASURING);
  await new Promise((settle) => setTimeout(settle, 300));

  return { container, unmount, drawingHeight };
}

function canvasHeightOf(container: HTMLElement) {
  const canvas = container.querySelector<HTMLElement>("[data-graph-canvas]");
  const height = canvas?.style.height;

  return height ? Number.parseFloat(height) : undefined;
}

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
