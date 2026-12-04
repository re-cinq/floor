// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { markerLine } from "./metro/line.fixtures";
import type { GraphLayout } from "./layout";
import { useLayout } from "./use-layout";
import { layoutMetro } from "./metro-layout";
import { singleReviewDefinition } from "./definition.fixtures";
import { LAYOUT_WAIT } from "./run-graph.test-helpers";

describe("useLayout", () => {
  it("returns the layout with the review node once it resolves, for a single-station line", async () => {
    const singleStationLine = markerLine({ entry: "review", exit: "review", nodeIds: ["review"], edges: [] });
    const { result } = renderHook(() => useLayout(singleStationLine));

    await waitFor(() => expect(result.current).toMatchObject({ nodes: [{ id: "review" }] }), LAYOUT_WAIT);
  });

  it("keeps the newer layout when an older one resolves last", async () => {
    const lineA = markerLine({ entry: "a", exit: "a", nodeIds: ["a"], edges: [] });
    const lineB = markerLine({ entry: "b", exit: "b", nodeIds: ["b"], edges: [] });
    const layoutOf = (id: string): GraphLayout => ({
      nodes: [{ id, x: 0, y: 0, width: 1, height: 1, ports: [] }],
      edges: [],
      contentBox: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    });
    const resolvers = new Map<string, (layout: GraphLayout) => void>();
    const deferredLayout = (definition: { entry: string }) =>
      new Promise<GraphLayout>((resolve) => resolvers.set(definition.entry, resolve));

    const { result, rerender } = renderHook(({ line }) => useLayout(line, undefined, deferredLayout), {
      initialProps: { line: lineA },
    });
    rerender({ line: lineB });
    await act(async () => resolvers.get("b")?.(layoutOf("b")));
    await act(async () => resolvers.get("a")?.(layoutOf("a")));

    expect(result.current).toEqual(layoutOf("b"));
  });

  it("passes the size and the layout options to the layout function", async () => {
    const line = markerLine({ entry: "a", exit: "a", nodeIds: ["a"], edges: [] });
    const calls: unknown[][] = [];

    const recordingLayout = async (...args: unknown[]): Promise<GraphLayout> => {
      calls.push(args);

      return { nodes: [], edges: [], contentBox: { minX: 0, minY: 0, maxX: 1, maxY: 1 } };
    };

    const size = { width: 10, height: 20 };
    const options = { compactStops: true };

    renderHook(() => useLayout(line, size, recordingLayout, options));

    await waitFor(() => expect(calls).toEqual([[line, size, options]]));
  });

  it("returns the metro layout when no layout function is given", async () => {
    const metroLayout = await layoutMetro(singleReviewDefinition);
    const { result } = renderHook(() => useLayout(singleReviewDefinition));

    await waitFor(() => expect(result.current).toEqual(metroLayout), LAYOUT_WAIT);
  });

  it("returns no layout when the layout function rejects a readable single-review line", async () => {
    const refusingLayout = () => Promise.reject(new Error("Line a|b|ok has no room for its label"));
    const { result, rerender } = renderHook(({ layout }) => useLayout(singleReviewDefinition, undefined, layout), {
      initialProps: { layout: layoutMetro },
    });
    await waitForLayout(result);
    rerender({ layout: refusingLayout });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });

    expect(result.current).toBeNull();
  });
});

async function waitForLayout(result: { current: GraphLayout | null }): Promise<void> {
  await waitFor(() => expect(result.current).not.toBeNull(), LAYOUT_WAIT);
}
