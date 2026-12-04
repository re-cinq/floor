// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { markerLine } from "./metro/line.fixtures";
import { layoutWithElk, type ElkLayout } from "./elk-layout";
import { useElkLayout } from "./use-elk-layout";
import type { AssemblyLineDefinition } from "./assembly-line-definition";
import { layoutMetro } from "./metro-layout";
import { singleReviewDefinition } from "./definition.fixtures";
import { LAYOUT_WAIT } from "./run-graph.test-helpers";

describe("useElkLayout", () => {
  it("returns the layout with the review node once it resolves, for a single-station line", async () => {
    const singleStationLine = markerLine({ entry: "review", exit: "review", nodeIds: ["review"], edges: [] });
    const { result } = renderHook(() => useElkLayout(singleStationLine));

    await waitFor(() => expect(result.current).toMatchObject({ nodes: [{ id: "review" }] }), LAYOUT_WAIT);
  });

  it("keeps the newer layout when an older one resolves last", async () => {
    const lineA = markerLine({ entry: "a", exit: "a", nodeIds: ["a"], edges: [] });
    const lineB = markerLine({ entry: "b", exit: "b", nodeIds: ["b"], edges: [] });
    const layoutOf = (id: string): ElkLayout => ({
      nodes: [{ id, x: 0, y: 0, width: 1, height: 1, ports: [] }],
      edges: [],
      contentBox: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    });
    const resolvers = new Map<string, (layout: ElkLayout) => void>();
    const deferredLayout = (definition: { entry: string }) =>
      new Promise<ElkLayout>((resolve) => resolvers.set(definition.entry, resolve));

    const { result, rerender } = renderHook(({ line }) => useElkLayout(line, undefined, deferredLayout), {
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

    const recordingLayout = async (...args: unknown[]): Promise<ElkLayout> => {
      calls.push(args);

      return { nodes: [], edges: [], contentBox: { minX: 0, minY: 0, maxX: 1, maxY: 1 } };
    };

    const size = { width: 10, height: 20 };
    const options = { compactStops: true };

    renderHook(() => useElkLayout(line, size, recordingLayout as never, options));

    await waitFor(() => expect(calls).toEqual([[line, size, options]]));
  });

  it("returns the metro layout when no layout function is given", async () => {
    const metroLayout = await layoutMetro(singleReviewDefinition);
    const { result } = renderHook(() => useElkLayout(singleReviewDefinition));

    await waitFor(() => expect(result.current).toEqual(metroLayout), LAYOUT_WAIT);
  });

  it("returns the ELK layout when the layout function rejects, for a single-review line", async () => {
    const elkLayout = await layoutWithElk(singleReviewDefinition);
    const refusingLayout = () => Promise.reject(new Error("Line a|b|ok has no room for its label"));
    const { result } = renderHook(() => useElkLayout(singleReviewDefinition, undefined, refusingLayout));

    await waitFor(() => expect(result.current).toEqual(elkLayout), LAYOUT_WAIT);
  });

  it("gives the ELK fallback the size and the layout options when the layout function rejects", async () => {
    const size = { width: 300, height: 120 };
    const options = { compactStops: true };
    const elkLayout = await layoutWithElk(singleReviewDefinition, size, options);
    const refusingLayout = () => Promise.reject(new Error("Line a|b|ok has no room for its label"));
    const { result } = renderHook(() => useElkLayout(singleReviewDefinition, size, refusingLayout, options));

    await waitFor(() => expect(result.current).toEqual(elkLayout), LAYOUT_WAIT);
  });

  it("returns no layout when the layout function and the ELK fallback both reject", async () => {
    const refusingLayout = () => Promise.reject(new Error("Line a|b|ok has no room for its label"));
    const unreadableDefinition: AssemblyLineDefinition = {
      ...singleReviewDefinition,
      get nodes(): never {
        throw new Error("unreadable");
      },
    };
    const { result, rerender } = renderHook(({ definition, layout }) => useElkLayout(definition, undefined, layout), {
      initialProps: { definition: singleReviewDefinition, layout: layoutMetro },
    });
    await waitForLayout(result);
    rerender({ definition: unreadableDefinition, layout: refusingLayout });

    await waitFor(() => expect(result.current).toBeNull(), LAYOUT_WAIT);
  });

  it("runs ELK once when the layout function is ELK and rejects", async () => {
    const single = countingDefinition();
    await layoutWithElk(single.definition).catch(() => null);
    const hooked = countingDefinition();
    renderHook(() => useElkLayout(hooked.definition, undefined, layoutWithElk));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });

    expect(hooked.reads()).toEqual(single.reads());
  });
});

function countingDefinition(): { definition: AssemblyLineDefinition; reads: () => number } {
  let reads = 0;
  const definition: AssemblyLineDefinition = {
    ...singleReviewDefinition,
    get nodes(): never {
      reads += 1;
      throw new Error("unreadable");
    },
  };

  return { definition, reads: () => reads };
}

async function waitForLayout(result: { current: ElkLayout | null }): Promise<void> {
  await waitFor(() => expect(result.current).not.toBeNull(), LAYOUT_WAIT);
}
