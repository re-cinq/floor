import { describe, expect, it } from "vitest";
import type { GraphLayout } from "./layout";
import { bentEdgesOf, crossingsOf, linesAlongside, linesOverLabels, linesThroughStations, linesThroughTitles, tinyTurns, uselessTurnsOf } from "./layout-geometry";

type Station = GraphLayout["nodes"][number];
type Edge = GraphLayout["edges"][number];

const stationAt = (id: string, across: number): Station => ({ id, x: across, y: 50, width: 140, height: 60, ports: [] });

const edgeAt = ({ from, to, on, d, labelBox }: Pick<Edge, "from" | "to" | "on" | "d" | "labelBox">): Edge => ({
  from,
  to,
  on,
  d,
  labelBox,
  kind: "forward",
  mid: { x: 0, y: 0, vertical: false },
});

const layoutOf = (nodes: Station[], edges: Edge[]): GraphLayout => ({ nodes, edges, contentBox: { minX: 0, minY: 0, maxX: 520, maxY: 400 } });

const labelBoxAt = (down: number, minX = 221, maxX = 279) => ({ minX, minY: down - 8, maxX, maxY: down + 8 });

const layoutWithOneEdgeAB = () =>
  layoutOf(
    [stationAt("a", 50), stationAt("b", 250)],
    [edgeAt({ from: "a", to: "b", on: "success", d: "M 120 50 L 180 50", labelBox: labelBoxAt(50) })],
  );

describe("linesThroughStations", () => {
  it("lists edge a|c|success through station b when its path runs straight across b", () => {
    const layout = layoutOf(
      [stationAt("a", 50), stationAt("b", 250), stationAt("c", 450)],
      [edgeAt({ from: "a", to: "c", on: "success", d: "M 120 50 L 380 50", labelBox: labelBoxAt(50) })],
    );

    expect(linesThroughStations(layout)).toEqual([{ edge: "a|c|success", station: "b" }]);
  });

  it("returns nothing for edge a|b|success whose path starts inside a and ends inside b", () => {
    const layout = layoutOf(
      [stationAt("a", 50), stationAt("b", 250)],
      [edgeAt({ from: "a", to: "b", on: "success", d: "M 50 50 L 250 50", labelBox: labelBoxAt(50, 121, 179) })],
    );

    expect(linesThroughStations(layout)).toEqual([]);
  });
});

describe("linesOverLabels", () => {
  it("lists edge a|b|success over the label of c|d|failed when its path runs through that label box", () => {
    const layout = layoutOf(
      [stationAt("a", 50), stationAt("b", 450), stationAt("c", 50), stationAt("d", 450)],
      [
        edgeAt({ from: "a", to: "b", on: "success", d: "M 120 50 L 380 50", labelBox: labelBoxAt(150) }),
        edgeAt({ from: "c", to: "d", on: "failed", d: "M 120 300 L 380 300", labelBox: labelBoxAt(50, 240, 290) }),
      ],
    );

    expect(linesOverLabels(layout)).toEqual([{ edge: "a|b|success", label: "c|d|failed" }]);
  });

  it("returns nothing for edge a|b|success whose path runs through its own label box", () => {
    const layout = layoutOf(
      [stationAt("a", 50), stationAt("b", 450)],
      [edgeAt({ from: "a", to: "b", on: "success", d: "M 120 50 L 380 50", labelBox: labelBoxAt(50) })],
    );

    expect(linesOverLabels(layout)).toEqual([]);
  });
});

describe("tinyTurns", () => {
  it("lists edge a|b|success with length 4 when its middle segment is 4 px under a minimum of 16", () => {
    const layout = layoutOf(
      [stationAt("a", 50), stationAt("b", 250)],
      [edgeAt({ from: "a", to: "b", on: "success", d: "M 100 50 L 200 50 L 200 54 L 300 54", labelBox: labelBoxAt(50) })],
    );

    expect(tinyTurns(layout, 16)).toEqual([{ edge: "a|b|success", length: 4 }]);
  });

  it("returns [] for edge a|b|success whose 4 px first and last segments attach to station ports", () => {
    const layout = layoutOf(
      [stationAt("a", 50), stationAt("b", 150)],
      [edgeAt({ from: "a", to: "b", on: "success", d: "M 100 50 L 104 50 L 104 150 L 108 150", labelBox: labelBoxAt(100) })],
    );

    expect(tinyTurns(layout, 16)).toEqual([]);
  });
});

describe("linesAlongside", () => {
  const layoutWithEdgeBC = (pathOfBC: string, labelDown: number) =>
    layoutOf(
      [stationAt("a", 50), stationAt("b", 250), stationAt("c", 450)],
      [
        edgeAt({ from: "a", to: "c", on: "success", d: "M 100 50 L 200 50", labelBox: labelBoxAt(50) }),
        edgeAt({ from: "b", to: "c", on: "success", d: pathOfBC, labelBox: labelBoxAt(labelDown) }),
      ],
    );

  it("returns nothing for a layout with one edge a|b|success", () => {
    expect(linesAlongside(layoutWithOneEdgeAB(), 8)).toEqual([]);
  });

  it("lists a|c|success beside b|c|success when their horizontal stretches run 1 px apart over 50 px", () => {
    const layout = layoutWithEdgeBC("M 150 51 L 250 51", 51);

    expect(linesAlongside(layout, 6)).toEqual([{ edge: "a|c|success", beside: "b|c|success" }]);
  });

  it("returns nothing for a|c|success crossing b|c|success at right angles", () => {
    const layout = layoutWithEdgeBC("M 150 47 L 150 120", 120);

    expect(linesAlongside(layout, 6)).toEqual([]);
  });

  it("lists a|c|success beside b|c|success when their vertical stretches run 2 px apart over 40 px", () => {
    const layout = layoutOf(
      [stationAt("a", 50), stationAt("b", 250), stationAt("c", 450)],
      [
        edgeAt({ from: "a", to: "c", on: "success", d: "M 100 50 L 100 150", labelBox: labelBoxAt(50) }),
        edgeAt({ from: "b", to: "c", on: "success", d: "M 102 110 L 102 200", labelBox: labelBoxAt(200) }),
      ],
    );

    expect(linesAlongside(layout, 6)).toEqual([{ edge: "a|c|success", beside: "b|c|success" }]);
  });
});

describe("linesThroughTitles", () => {
  it("lists review|retrospective|failed running through retrospective's title", () => {
    const marker = { ...stationAt("retrospective", 250), width: 22, titleBox: { minX: 200, minY: 62, maxX: 300, maxY: 78 } };
    const layout = layoutOf(
      [stationAt("review", 450), marker],
      [edgeAt({ from: "review", to: "retrospective", on: "failed", d: "M 380 70 L 261 70", labelBox: labelBoxAt(150) })],
    );

    expect(linesThroughTitles(layout)).toEqual([{ edge: "review|retrospective|failed", title: "retrospective" }]);
  });
});

describe("crossingsOf", () => {
  const layoutWithEdgesACAndBD = (pathOfAC: string, pathOfBD: string) =>
    layoutOf(
      [stationAt("a", 50), stationAt("b", 150), stationAt("c", 350), stationAt("d", 450)],
      [
        edgeAt({ from: "a", to: "c", on: "success", d: pathOfAC, labelBox: labelBoxAt(50) }),
        edgeAt({ from: "b", to: "d", on: "success", d: pathOfBD, labelBox: labelBoxAt(0) }),
      ],
    );

  it("returns nothing for a layout with one edge a|b|success", () => {
    expect(crossingsOf(layoutWithOneEdgeAB())).toEqual([]);
  });

  it("lists a|c|success crossing b|d|success when a horizontal stretch runs through a vertical one", () => {
    const layout = layoutWithEdgesACAndBD("M 100 50 L 300 50", "M 200 0 L 200 120");

    expect(crossingsOf(layout)).toEqual([{ edge: "a|c|success", crosses: "b|d|success" }]);
  });

  it("lists b|d|success crossing a|c|success when the earlier edge is the vertical one", () => {
    const layout = layoutWithEdgesACAndBD("M 100 50 L 300 50", "M 200 0 L 200 120");
    const bdFirst = { ...layout, edges: [...layout.edges].reverse() };

    expect(crossingsOf(bdFirst)).toEqual([{ edge: "b|d|success", crosses: "a|c|success" }]);
  });

  it("lists a|c|success crossing b|d|success twice when the paths cross at two points", () => {
    const layout = layoutWithEdgesACAndBD("M 100 50 L 300 50", "M 150 0 L 150 100 L 250 100 L 250 0");

    expect(crossingsOf(layout)).toEqual([
      { edge: "a|c|success", crosses: "b|d|success" },
      { edge: "a|c|success", crosses: "b|d|success" },
    ]);
  });

  it("returns nothing when b|d|success only touches a|c|success at its end", () => {
    const layout = layoutWithEdgesACAndBD("M 100 50 L 300 50", "M 200 50 L 200 120");

    expect(crossingsOf(layout)).toEqual([]);
  });

  it("lists one crossing where a line crosses at another line's straight-on midpoint", () => {
    const layout = layoutWithEdgesACAndBD("M 100 50 L 200 50 L 300 50", "M 200 0 L 200 120");

    expect(crossingsOf(layout)).toEqual([{ edge: "a|c|success", crosses: "b|d|success" }]);
  });
});

describe("uselessTurnsOf", () => {
  const uselessTurnsOfPath = (d: string, labelDown: number) =>
    uselessTurnsOf(layoutOf([stationAt("a", 50), stationAt("b", 250)], [edgeAt({ from: "a", to: "b", on: "success", d, labelBox: labelBoxAt(labelDown) })]));

  it("returns nothing for the straight edge a|b|success", () => {
    expect(uselessTurnsOf(layoutWithOneEdgeAB())).toEqual([]);
  });

  it("lists a|b|success with 4 extra turns when it detours between two ends level with each other", () => {
    const detouringEdge = edgeAt({
      from: "a",
      to: "b",
      on: "success",
      d: "M 100 50 L 150 50 L 150 80 L 250 80 L 250 50 L 300 50",
      labelBox: labelBoxAt(80),
    });

    expect(uselessTurnsOf(layoutOf([stationAt("a", 50), stationAt("b", 250)], [detouringEdge]))).toEqual([{ edge: "a|b|success", extra: 4 }]);
  });

  it("lists nothing for a two-turn step to an end ahead but offset", () => {
    expect(uselessTurnsOfPath("M 100 50 L 200 50 L 200 90 L 300 90", 90)).toEqual([]);
  });

  it("lists nothing for a four-turn loop back to an end behind", () => {
    expect(uselessTurnsOfPath("M 300 50 L 350 50 L 350 100 L 50 100 L 50 150 L 100 150", 100)).toEqual([]);
  });

  it("lists nothing for a one-turn corner to an end ahead along both directions", () => {
    expect(uselessTurnsOfPath("M 100 50 L 200 50 L 200 100", 100)).toEqual([]);
  });

  it("lists nothing for a three-turn corner to an end behind the start", () => {
    expect(uselessTurnsOfPath("M 300 50 L 350 50 L 350 100 L 100 100 L 100 150", 100)).toEqual([]);
  });

  it("lists nothing for a four-turn loop back to an end behind a westbound start", () => {
    expect(uselessTurnsOfPath("M 100 50 L 50 50 L 50 100 L 350 100 L 350 150 L 300 150", 100)).toEqual([]);
  });

  it("lists a|b|success with 2 extra turns when it arrives opposite to how it left after 4 turns", () => {
    expect(uselessTurnsOfPath("M 300 50 L 350 50 L 350 150 L 200 150 L 200 100 L 100 100", 100)).toEqual([{ edge: "a|b|success", extra: 2 }]);
  });

  it("lists nothing for a four-turn loop arriving opposite at the height it left", () => {
    expect(uselessTurnsOfPath("M 100 50 L 150 50 L 150 90 L 350 90 L 350 50 L 300 50", 150)).toEqual([]);
  });

  it("lists nothing for a straight path that repeats a point", () => {
    expect(uselessTurnsOfPath("M 100 50 L 200 50 L 200 50 L 300 50", 50)).toEqual([]);
  });

  it("lists nothing for a path of a single point", () => {
    expect(uselessTurnsOfPath("M 100 50", 50)).toEqual([]);
  });

  it("lists nothing for a path without coordinates", () => {
    expect(uselessTurnsOfPath("M L", 50)).toEqual([]);
  });
});

describe("bentEdgesOf", () => {
  const bentEdgesOfPath = (d: string) =>
    bentEdgesOf(layoutOf([stationAt("a", 50), stationAt("b", 250)], [edgeAt({ from: "a", to: "b", on: "success", d, labelBox: labelBoxAt(50) })]));

  it("returns nothing for a straight two-point path", () => {
    expect(bentEdgesOfPath("M 120 50 L 180 50")).toEqual([]);
  });

  it("returns a|b|success for a path with one corner", () => {
    expect(bentEdgesOfPath("M 100 50 L 200 50 L 200 100")).toEqual(["a|b|success"]);
  });

  it("returns nothing for a path with a straight-on midpoint", () => {
    expect(bentEdgesOfPath("M 100 50 L 150 50 L 200 50")).toEqual([]);
  });
});
