import { describe, it, expect } from "vitest";
import { IDENTITY } from "./viewport";
import { initialViewport, viewportReducer, type ViewportState } from "./viewport-state";

describe("viewportReducer", () => {
  const readableState: ViewportState = {
    drawing: { width: 400, height: 200 },
    box: { width: 1000, height: 1000 },
    transform: { scale: 1, x: 300, y: 400 },
    follows: "readable",
  };
  const movedState: ViewportState = { ...readableState, transform: { scale: 1, x: 350, y: 380 }, follows: "person" };
  const wideMovedState: ViewportState = { ...movedState, drawing: { width: 2000, height: 1000 } };
  const largeDrawingState: ViewportState = {
    drawing: { width: 3000, height: 2000 },
    box: { width: 1000, height: 1000 },
    transform: IDENTITY,
    follows: "person",
  };

  it("fits a 2000 x 1000 drawing at scale 0.8, 0, 100 once a 1000 x 1000 box is measured", () => {
    const drawing = { width: 2000, height: 1000 };
    const box = { width: 1000, height: 1000 };

    expect(viewportReducer(initialViewport(drawing), { type: "measured", box })).toEqual({
      drawing,
      box,
      transform: { scale: 0.8, x: 0, y: 100 },
      follows: "readable",
    });
  });

  it("keeps a view the person moved to 350, 380 when the box is measured again at 800 x 600", () => {
    const box = { width: 800, height: 600 };

    expect(viewportReducer(movedState, { type: "measured", box })).toEqual({ ...movedState, box });
  });

  it("holds a view the person moved to 350, 380 at 152, 152 when the box shrinks to 200 x 200", () => {
    const box = { width: 200, height: 200 };

    expect(viewportReducer(movedState, { type: "measured", box })).toEqual({
      ...movedState,
      box,
      transform: { scale: 1, x: 152, y: 152 },
    });
  });

  it("fits a drawing redrawn at 800 x 400 at 100, 300 while the view is still fitted", () => {
    const drawing = { width: 800, height: 400 };

    expect(viewportReducer(readableState, { type: "redrawn", drawing })).toEqual({
      ...readableState,
      drawing,
      transform: { scale: 1, x: 100, y: 300 },
    });
  });

  it("moves a fitted 400 x 200 drawing by a drag of 50, -20 and marks it no longer fitted", () => {
    expect(viewportReducer(readableState, { type: "dragged", drag: { x: 50, y: -20 } })).toEqual({
      ...readableState,
      transform: { scale: 1, x: 350, y: 380 },
      follows: "person",
    });
  });

  it("holds a 400 x 200 drawing at x 952 when a drag of 5000, 0 would take it out of a 1000 x 1000 box", () => {
    expect(viewportReducer(readableState, { type: "dragged", drag: { x: 5000, y: 0 } })).toEqual({
      ...readableState,
      transform: { scale: 1, x: 952, y: 400 },
      follows: "person",
    });
  });

  it("moves a 400 x 200 drawing up 50 and left 30 for a scroll of 30, 50 and marks it no longer fitted", () => {
    expect(viewportReducer(readableState, { type: "scrolled", delta: { x: 30, y: 50 } })).toEqual({
      ...readableState,
      transform: { scale: 1, x: 270, y: 350 },
      follows: "person",
    });
  });

  it("doubles the scale at the pointer 100, 50 for a pinch of -100 and marks it no longer fitted", () => {
    const originState: ViewportState = { ...readableState, transform: IDENTITY };

    expect(viewportReducer(originState, { type: "pinched", anchor: { x: 100, y: 50 }, delta: -100 })).toEqual({
      ...originState,
      transform: { scale: 2, x: -100, y: -50 },
      follows: "person",
    });
  });

  it("enlarges a fitted view to scale 1.25 around the center of a 1000 x 1000 box when zoomed in", () => {
    expect(viewportReducer(readableState, { type: "zoomed", direction: "in" })).toEqual({
      ...readableState,
      transform: { scale: 1.25, x: 250, y: 375 },
      follows: "person",
    });
  });

  it("shrinks a fitted view to scale 0.8 around the center of a 1000 x 1000 box when zoomed out", () => {
    expect(viewportReducer(readableState, { type: "zoomed", direction: "out" })).toEqual({
      ...readableState,
      transform: { scale: 0.8, x: 340, y: 420 },
      follows: "person",
    });
  });

  it("puts a view the person moved to 350, 380 back to the fit at 300, 400 and marks it following the whole drawing", () => {
    expect(viewportReducer(movedState, { type: "fit" })).toEqual({ ...readableState, follows: "whole" });
  });

  it("shows a moved 2000 x 1000 drawing whole at scale 0.5, 0, 250 in a 1000 x 1000 box when fitted", () => {
    expect(viewportReducer(wideMovedState, { type: "fit" }).transform).toEqual({ scale: 0.5, x: 0, y: 250 });
  });

  it("keeps a 2000 x 1000 drawing whole at scale 0.25, 0, 125 when the box is measured again at 500 x 500 after a fit", () => {
    const wholeState = viewportReducer(wideMovedState, { type: "fit" });

    expect(viewportReducer(wholeState, { type: "measured", box: { width: 500, height: 500 } }).transform).toEqual({
      scale: 0.25,
      x: 0,
      y: 125,
    });
  });

  it("shows a 4000 x 1000 drawing redrawn after a fit whole at scale 0.25, 0, 375 in a 1000 x 1000 box", () => {
    const wholeState = viewportReducer(movedState, { type: "fit" });

    expect(viewportReducer(wholeState, { type: "redrawn", drawing: { width: 4000, height: 1000 } }).transform).toEqual({
      scale: 0.25,
      x: 0,
      y: 375,
    });
  });

  it("keeps a 2000 x 1000 drawing at 10, 260 scale 0.5 when the same box is measured after a fit and a drag of 10, 10", () => {
    const wholeState = viewportReducer(wideMovedState, { type: "fit" });
    const draggedState = viewportReducer(wholeState, { type: "dragged", drag: { x: 10, y: 10 } });

    expect(viewportReducer(draggedState, { type: "measured", box: { width: 1000, height: 1000 } }).transform).toEqual({
      scale: 0.5,
      x: 10,
      y: 260,
    });
  });

  it("gives the identity transform for a fit in an unmeasured box", () => {
    expect(viewportReducer(initialViewport({ width: 2000, height: 1000 }), { type: "fit" }).transform).toEqual(IDENTITY);
  });

  it("pans to x -724 to bring a node at 1500 to 1700 inside a 1000 wide box with a 24 margin", () => {
    const area = { minX: 1500, minY: 100, maxX: 1700, maxY: 200 };

    expect(viewportReducer(largeDrawingState, { type: "revealed", area })).toEqual({
      ...largeDrawingState,
      transform: { scale: 1, x: -724, y: 0 },
    });
  });

  it("pans to y -324 to bring a node at 600 to 700 above a 400px strip covering the bottom of the box", () => {
    const area = { minX: 100, minY: 600, maxX: 300, maxY: 700 };
    const tallBoxState = { ...largeDrawingState, box: { width: 1000, height: 800 }, transform: { scale: 1, x: 0, y: 0 } };

    expect(viewportReducer(tallBoxState, { type: "revealed", area, coveredBelow: 400 })).toEqual({
      ...tallBoxState,
      transform: { scale: 1, x: 0, y: -324 },
    });
  });

  it("leaves the view where it is when revealing a node at 100 to 300 that is already inside a 1000 wide box", () => {
    const area = { minX: 100, minY: 100, maxX: 300, maxY: 200 };

    expect(viewportReducer(largeDrawingState, { type: "revealed", area })).toEqual(largeDrawingState);
  });

  it("keeps a fitted view fitted when revealing a node at 0 to 200 that is already in view", () => {
    const area = { minX: 0, minY: 0, maxX: 200, maxY: 100 };

    expect(viewportReducer(readableState, { type: "revealed", area })).toEqual(readableState);
  });
});
