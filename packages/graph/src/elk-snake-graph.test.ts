import { describe, it, expect } from "vitest";
import type { ElkNode } from "elkjs/lib/elk-api";
import { anchoredRowsOf, aspectBucketOf, columnsOf, columnsPerRowFor, rowShapeOf, rowsOf, widthBucketOf, snakeGraphOf, wrappedRowsOf } from "./elk-snake-graph";
import { elkGraphOf } from "./elk-graph";
import { markerLine } from "./metro/line.fixtures";

const layoutWith = (...children: ElkNode[]): ElkNode => ({ id: "root", children });

describe("columnsOf", () => {
  it("puts the one station of a laid-out line in column 0", () => {
    const laidOut = layoutWith({ id: "plan", x: 12, y: 12, width: 140, height: 60 });

    expect(columnsOf(laidOut)).toEqual(new Map([["plan", 0]]));
  });

  it("puts plan and code, side by side, in columns 0 and 1", () => {
    const laidOut = layoutWith(
      { id: "plan", x: 12, y: 12, width: 140, height: 60 },
      { id: "code", x: 208, y: 12, width: 140, height: 60 },
    );

    expect(columnsOf(laidOut)).toEqual(
      new Map([
        ["plan", 0],
        ["code", 1],
      ]),
    );
  });

  it("puts the exit dot listed last, between plan and code, in column 1", () => {
    const laidOut = layoutWith(
      { id: "plan", x: 12, y: 12, width: 140, height: 60 },
      { id: "code", x: 404, y: 12, width: 140, height: 60 },
      { id: "plan|done|rejected:exit", x: 208, y: 35, width: 14, height: 14 },
    );

    expect(columnsOf(laidOut)).toEqual(
      new Map([
        ["plan", 0],
        ["plan|done|rejected:exit", 1],
        ["code", 2],
      ]),
    );
  });

  it("keeps docs, starting inside review's 300 px span, in review's column after a narrow exit dot", () => {
    const laidOut = layoutWith(
      { id: "review", x: 12, y: 12, width: 300, height: 60 },
      { id: "review|done|rejected:exit", x: 100, y: 90, width: 14, height: 14 },
      { id: "docs", x: 150, y: 120, width: 140, height: 60 },
    );

    expect(columnsOf(laidOut)).toEqual(
      new Map([
        ["review", 0],
        ["review|done|rejected:exit", 0],
        ["docs", 0],
      ]),
    );
  });
});

describe("rowsOf", () => {
  it("puts the one column of a 1-column line in row 0", () => {
    expect(rowsOf(1, 5)).toEqual([0]);
  });

  it("splits a 6-column line at 5 per row into two rows of 3", () => {
    expect(rowsOf(6, 5)).toEqual([0, 0, 0, 1, 1, 1]);
  });
});

describe("columnsPerRowFor", () => {
  const thirteenColumns = { columnCount: 13, columnWidth: 200, rowHeight: 100 };

  it("puts 7 of 13 columns in a row of an 8:1 box, two rows", () => {
    expect(columnsPerRowFor({ ...thirteenColumns, boxAspect: 8 })).toEqual(7);
  });

  it("puts 3 of 13 columns in a row of a square box, five rows", () => {
    expect(columnsPerRowFor({ ...thirteenColumns, boxAspect: 1 })).toEqual(3);
  });

  it("keeps 5 columns per row when the box is not measured", () => {
    expect(columnsPerRowFor(thirteenColumns)).toEqual(5);
  });

  it("puts 7 of 13 200 px columns in a row of a 1400 px wide box, two rows", () => {
    expect(columnsPerRowFor({ ...thirteenColumns, boxWidth: 1400 })).toEqual(7);
  });

  it("splits 13 columns into three even rows of 5 in a 1000 px wide box", () => {
    expect(columnsPerRowFor({ ...thirteenColumns, boxWidth: 1000 })).toEqual(5);
  });

  it("puts 1 column in a row of a box narrower than one column", () => {
    expect(columnsPerRowFor({ ...thirteenColumns, boxWidth: 150 })).toEqual(1);
  });

  it("follows the box's width over its aspect when given both", () => {
    expect(columnsPerRowFor({ ...thirteenColumns, boxWidth: 1400, boxAspect: 1 })).toEqual(7);
  });

  it("keeps a line of no width on one row of 13 in a 1000 px wide box", () => {
    expect(columnsPerRowFor({ columnCount: 13, columnWidth: 0, rowHeight: 0, boxWidth: 1000 })).toEqual(13);
  });

  it("keeps 5 columns per row for a line with no columns in a measured square box", () => {
    expect(columnsPerRowFor({ columnCount: 0, columnWidth: 0, rowHeight: 0, boxAspect: 1 })).toEqual(5);
  });

  it("keeps 5 columns per row for a line with no columns in a 1000 px wide box", () => {
    expect(columnsPerRowFor({ columnCount: 0, columnWidth: 0, rowHeight: 0, boxWidth: 1000 })).toEqual(5);
  });

  it("keeps a line of no size on one row of 13", () => {
    expect(columnsPerRowFor({ columnCount: 13, columnWidth: 0, rowHeight: 0, boxAspect: 1 })).toEqual(13);
  });

  it("keeps a 1-column line at 1 per row in any box", () => {
    expect(columnsPerRowFor({ columnCount: 1, columnWidth: 200, rowHeight: 100, boxAspect: 1 / 8 })).toEqual(1);
  });
});

describe("rowShapeOf", () => {
  const threeColumns = new Map([["plan", 0], ["code", 1], ["test", 2]]);

  it("measures a 600x100 one-row line of 3 columns as 200 wide columns on a 100 tall row", () => {
    expect(rowShapeOf({ id: "root", width: 600, height: 100 }, threeColumns, { boxAspect: 2 })).toEqual({ columnCount: 3, columnWidth: 200, rowHeight: 100, boxAspect: 2 });
  });

  it("measures a line ELK gave no size as 0 wide columns on a 0 tall row", () => {
    expect(rowShapeOf({ id: "root" }, threeColumns)).toEqual({ columnCount: 3, columnWidth: 0, rowHeight: 0 });
  });
});

describe("widthBucketOf", () => {
  it("rounds a 1013 px wide box down to 1000", () => {
    expect(widthBucketOf({ width: 1013, height: 50 })).toEqual(1000);
  });

  it("puts 1039 px in the same bucket as 1000 px", () => {
    expect(widthBucketOf({ width: 1039, height: 50 })).toEqual(widthBucketOf({ width: 1000, height: 50 }));
  });

  it("returns undefined for a box not measured yet", () => {
    expect(widthBucketOf(null)).toBeUndefined();
  });

  it("returns undefined for a box with no width", () => {
    expect(widthBucketOf({ width: 0, height: 50 })).toBeUndefined();
  });
});

describe("aspectBucketOf", () => {
  it("rounds an 800x200 box to the 4:1 bucket", () => {
    expect(aspectBucketOf({ width: 800, height: 200 })).toEqual(4);
  });

  it("puts 810x200 in the same bucket as 800x200", () => {
    expect(aspectBucketOf({ width: 810, height: 200 })).toEqual(aspectBucketOf({ width: 800, height: 200 }));
  });

  it("returns undefined for a box not measured yet", () => {
    expect(aspectBucketOf(null)).toBeUndefined();
  });

  it("returns undefined for a box with no width", () => {
    expect(aspectBucketOf({ width: 0, height: 200 })).toBeUndefined();
  });

  it("returns undefined for a box with no height", () => {
    expect(aspectBucketOf({ width: 800, height: 0 })).toBeUndefined();
  });
});

describe("wrappedRowsOf", () => {
  it("returns undefined when the columns fit one row", () => {
    expect(wrappedRowsOf(new Map([["plan", 0], ["code", 1]]), 2)).toBeUndefined();
  });

  it("gives each child the row of its column when 3 columns pass 2 per row", () => {
    const columns = new Map([["plan", 0], ["code", 1], ["test", 2]]);

    expect(wrappedRowsOf(columns, 2)).toEqual(new Map([["plan", 0], ["code", 0], ["test", 1]]));
  });
});

describe("anchoredRowsOf", () => {
  const flatOf = (edgeKey: string, sourceId: string, targetId: string): ElkNode => ({
    id: "root",
    children: [
      { id: sourceId, width: 8, height: 8, ports: [{ id: `${edgeKey}:out`, width: 8, height: 8 }] },
      { id: targetId, width: 8, height: 8, ports: [{ id: `${edgeKey}:in`, width: 8, height: 8 }] },
    ],
    edges: [{ id: edgeKey, sources: [`${edgeKey}:out`], targets: [`${edgeKey}:in`] }],
  });

  it("moves plan's rejected end dot from row 1 to plan's row 0", () => {
    const edgeKey = "plan|done|rejected";
    const flat = flatOf(edgeKey, "plan", `${edgeKey}:exit`);

    expect(anchoredRowsOf(flat, new Map([["plan", 0], [`${edgeKey}:exit`, 1]]))).toEqual(new Map([["plan", 0], [`${edgeKey}:exit`, 0]]));
  });

  it("moves test's failed stub toward undeclared nobody from row 2 to test's row 1", () => {
    const edgeKey = "test|nobody|failed";
    const flat = flatOf(edgeKey, "test", `${edgeKey}:stub`);

    expect(anchoredRowsOf(flat, new Map([["test", 1], [`${edgeKey}:stub`, 2]]))).toEqual(new Map([["test", 1], [`${edgeKey}:stub`, 1]]));
  });

  it("moves the source stub of undeclared ghost into plan from row 1 to plan's row 0", () => {
    const edgeKey = "ghost|plan|success";
    const flat = flatOf(edgeKey, `${edgeKey}:source-stub`, "plan");

    expect(anchoredRowsOf(flat, new Map([["plan", 0], [`${edgeKey}:source-stub`, 1]]))).toEqual(new Map([["plan", 0], [`${edgeKey}:source-stub`, 0]]));
  });
});

describe("snakeGraphOf", () => {
  const planCodeSnake = (): ElkNode =>
    snakeGraphOf(
      elkGraphOf(markerLine({ kind: "agent", entry: "plan", exit: "code", nodeIds: ["plan", "code"], edges: [] })),
      new Map([["plan", 0], ["code", 1]]),
    );

  it("runs row:0 right and row:1 left, both routed at right angles", () => {
    expect(planCodeSnake()).toMatchObject({
      children: [
        { id: "row:0", layoutOptions: { "elk.direction": "RIGHT", "elk.edgeRouting": "ORTHOGONAL" } },
        { id: "row:1", layoutOptions: { "elk.direction": "LEFT", "elk.edgeRouting": "ORTHOGONAL" } },
      ],
    });
  });

  it("puts plan in row:0 and code in row:1 under a root that runs down", () => {
    const snake = planCodeSnake();

    expect(snake).toMatchObject({
      id: "root",
      layoutOptions: { "elk.direction": "DOWN", "elk.hierarchyHandling": "SEPARATE_CHILDREN" },
      children: [
        { id: "row:0", children: [{ id: "plan" }] },
        { id: "row:1", children: [{ id: "code" }] },
      ],
    });
  });

  const planCodeTestSnake = (): ElkNode =>
    snakeGraphOf(
      elkGraphOf(
        markerLine({ kind: "agent", entry: "plan", exit: "test", nodeIds: ["plan", "code", "test"], edges: [["plan", "code", "success"], ["code", "test", "success"]] }),
      ),
      new Map([["plan", 0], ["code", 1], ["test", 1]]),
    );

  it("turns code's out-port west and test's in-port east on row:1, which runs left", () => {
    const snake = planCodeTestSnake();

    expect(snake.children?.[1]).toMatchObject({
      id: "row:1",
      children: [
        { id: "code", ports: expect.arrayContaining([{ id: "code|test|success:out", layoutOptions: { "elk.port.side": "WEST" }, width: 8, height: 8 }]) },
        { id: "test", ports: expect.arrayContaining([{ id: "code|test|success:in", layoutOptions: { "elk.port.side": "EAST" }, width: 8, height: 8 }]) },
      ],
    });
  });

  it("splits plan|code|success from row:0 to row:1 into an out part, a between part with the label, and an in part, through ports on the row ends", () => {
    expect(planCodeTestSnake()).toMatchObject({
      children: [
        {
          id: "row:0",
          layoutOptions: { "elk.portConstraints": "FIXED_SIDE" },
          ports: [{ id: "plan|code|success:rowout", width: 0, height: 0, layoutOptions: { "elk.port.side": "EAST" } }],
          edges: expect.arrayContaining([{ id: "plan|code|success#out", sources: ["plan|code|success:out"], targets: ["plan|code|success:rowout"] }]),
        },
        {
          id: "row:1",
          layoutOptions: { "elk.portConstraints": "FIXED_SIDE" },
          ports: [{ id: "plan|code|success:rowin", width: 0, height: 0, layoutOptions: { "elk.port.side": "EAST" } }],
          edges: expect.arrayContaining([{ id: "plan|code|success#in", sources: ["plan|code|success:rowin"], targets: ["plan|code|success:in"] }]),
        },
      ],
      edges: [
        {
          id: "plan|code|success#between",
          sources: ["plan|code|success:rowout"],
          targets: ["plan|code|success:rowin"],
          labels: [expect.objectContaining({ text: "success" })],
        },
      ],
    });
  });

  it("puts stop relay's in-port on its right edge and out-port at x 0 on row:1, which runs left", () => {
    const relayLine = markerLine({
      entry: "plan",
      exit: "code",
      nodeIds: ["plan", "relay", "code"],
      edges: [["plan", "relay", "success"], ["relay", "code", "always"]],
    });
    const flat = elkGraphOf(relayLine, undefined, { compactStops: true });
    const { width } = (flat.children ?? []).find((child) => child.id === "relay") ?? {};
    const snake = snakeGraphOf(flat, new Map([["plan", 0], ["relay", 1], ["code", 1]]));
    const { children = [] } = snake;
    const [, row] = children;

    expect(row.children).toContainEqual(
      expect.objectContaining({
        id: "relay",
        ports: [
          { id: "plan|relay|success:in", x: width, y: 14, width: 0, height: 0 },
          { id: "relay|code|always:out", x: 0, y: 14, width: 0, height: 0 },
        ],
      }),
    );
  });

  it("keeps code|test|success, both ends on row:1, in row:1's edges and off the root", () => {
    const { children = [], edges = [] } = planCodeTestSnake();
    const [, row] = children;

    expect({ rowEdges: row.edges, rootHasEdge: edges.some((edge) => edge.id === "code|test|success") }).toEqual({
      rowEdges: expect.arrayContaining([
        { id: "code|test|success", sources: ["code|test|success:out"], targets: ["code|test|success:in"], labels: [expect.objectContaining({ text: "success" })] },
      ]),
      rootHasEdge: false,
    });
  });
});
