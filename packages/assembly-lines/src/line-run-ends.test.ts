import { describe, expect, it } from "vitest";
import { agentStation } from "./diamond.fixtures.js";
import { FAN_STATIONS, fanLine } from "./fanout.fixtures.js";
import { coverageContextOf, needCoverage } from "./line-needs.js";
import { validateLine } from "./line-validation.js";
import type { LineBody, LineEdge, LineNode, NeedSpec, StationBody } from "@re-cinq/floor-contracts";

const DRAFT: NeedSpec = { name: "draft", kind: "value" };
const PERSON: StationBody = { kind: "human", outcomes: ["success"], needs: [], produces: [] };
const FAN_BODIES = new Map<string, StationBody>(Object.entries(FAN_STATIONS));
const [SPLIT_WORK, WORK_MERGE, WORK_FAILED, MERGE_DONE] = fanLine().edges;
const ITEM_MISS = `node "work" needs "item", which only a branch of a fan-out is given`;

function problemsOf(line: LineBody, stations: Record<string, StationBody> = {}): string[] {
  const bodies = new Map(Object.entries(stations));

  return validateLine(line, { stations: new Set(bodies.keys()), bodies });
}

function fanProblems(line: LineBody): string[] {
  return validateLine(line, { stations: new Set(FAN_BODIES.keys()), bodies: FAN_BODIES });
}

function lineOf(nodes: LineNode[], edges: LineEdge[], patch: Partial<LineBody> = {}): LineBody {
  return { entry: nodes[0]!.id, exit: "done", args: {}, nodes: [...nodes, { id: "done" }], edges, ...patch };
}

function markerCycle(back: Partial<LineEdge> = {}): LineBody {
  return lineOf(
    [{ id: "m1" }, { id: "m2" }],
    [
      { from: "m1", to: "m2", on: "success" },
      { from: "m2", to: "m1", on: "success", ...back },
      { from: "m1", to: "done", on: "failed" },
    ],
  );
}

function reviewWaitCycle(): LineBody {
  return lineOf(
    [{ id: "review", station: "reviewer" }, { id: "wait" }],
    [
      { from: "review", to: "wait", on: "failed" },
      { from: "wait", to: "review", on: "success" },
      { from: "review", to: "done", on: "success" },
    ],
  );
}

function readerLine(patch: Partial<LineBody> = {}, node: Partial<LineNode> = {}): LineBody {
  return lineOf([{ id: "read", station: "reader", ...node }], [{ from: "read", to: "done", on: "always" }], patch);
}

function readerProblems(need: NeedSpec, line: LineBody = readerLine()): string[] {
  return problemsOf(line, { reader: agentStation([need]) });
}

function retriedBodyLine(): LineBody {
  return fanLine({
    edges: [SPLIT_WORK!, WORK_MERGE!, MERGE_DONE!, { from: "work", to: "work", on: "failed", iterationMax: 2 }, { from: "split", to: "failed", on: "failed" }],
  });
}

function itemlessWorker(): StationBody {
  return { ...FAN_STATIONS.worker!, needs: [] };
}

function makerFailsToUser(): LineBody {
  return lineOf(
    [{ id: "make", station: "maker" }, { id: "use", station: "user" }],
    [
      { from: "make", to: "use", on: "success" },
      { from: "make", to: "use", on: "failed" },
      { from: "use", to: "done", on: "always" },
    ],
  );
}

describe("validateLine on a cycle with a marker", () => {
  it('refuses the markers "m1" and "m2" going round with no iteration_max', () => {
    expect(problemsOf(markerCycle())).toEqual([`cycle through "m1", "m2" has no iteration_max, no unattended_max and no human node`]);
  });

  it('names the marker "wait" beside the station node "review" it goes round with', () => {
    expect(problemsOf(reviewWaitCycle(), { reviewer: agentStation([]) })).toEqual([`cycle through "review", "wait" has no iteration_max, no unattended_max and no human node`]);
  });

  it("accepts a marker cycle whose back edge has iteration_max 2", () => {
    expect(problemsOf(markerCycle({ iterationMax: 2 }))).toEqual([]);
  });

  it('accepts a marker cycle through the human node "review"', () => {
    expect(problemsOf(reviewWaitCycle(), { reviewer: PERSON })).toEqual([]);
  });
});

describe("validateLine on the needs the floor fills after a failure", () => {
  it.each(["previous_error", "previous_failures"])('accepts a required "%s", which the floor treats as optional', (name) => {
    expect(readerProblems({ name, kind: "value" })).toEqual([]);
  });

  it('accepts an optional "previous_error"', () => {
    expect(readerProblems({ name: "previous_error", kind: "value", optional: true })).toEqual([]);
  });

  it('accepts a required need "why" bound as "previous_error"', () => {
    const line = readerLine({}, { bind: { why: "previous_error" } });

    expect(readerProblems({ name: "why", kind: "value" }, line)).toEqual([]);
  });
});

describe("validateLine on a required item", () => {
  it('refuses "item" at a node no fan-out runs', () => {
    expect(readerProblems({ name: "item", kind: "value" })).toEqual([`node "read" needs "item", which only a branch of a fan-out is given`]);
  });

  it('accepts "item" given as a line argument to a plain node', () => {
    expect(readerProblems({ name: "item", kind: "value" }, readerLine({ args: { item: { kind: "value" } } }))).toEqual([]);
  });

  it('accepts "item" that "make" produces on the way into the plain node "read"', () => {
    const line = lineOf([{ id: "make", station: "maker" }, { id: "read", station: "reader" }], [{ from: "make", to: "read", on: "always" }, { from: "read", to: "done", on: "always" }]);
    const stations = { maker: agentStation([], [{ name: "item", kind: "value" }]), reader: agentStation([{ name: "item", kind: "value" }]) };

    expect(problemsOf(line, stations)).toEqual([]);
  });

  it("refuses a body with a retry edge onto itself", () => {
    const line = retriedBodyLine();

    expect(fanProblems(line)).toEqual([`${ITEM_MISS}; it is also reached by the edge from "work" on "failed"`]);
  });

  it("refuses a body the join sends back to", () => {
    const line = fanLine({ edges: [...fanLine().edges, { from: "merge", to: "work", on: "failed", iterationMax: 1 }] });

    expect(fanProblems(line)).toEqual([`${ITEM_MISS}; it is also reached by the edge from "merge" on "failed"`]);
  });

  it('refuses a body its source also reaches on "failed"', () => {
    const line = fanLine({ edges: [...fanLine().edges, { from: "split", to: "work", on: "failed" }] });

    expect(fanProblems(line)).toEqual([`${ITEM_MISS}; it is also reached by the edge from "split" on "failed"`]);
  });

  it("refuses a body that is the entry of the line", () => {
    const [split, ...rest] = fanLine().nodes;
    const line = fanLine({ entry: "work", nodes: [{ ...split!, start: "manual.split" }, ...rest] });

    expect(fanProblems(line)).toEqual([`${ITEM_MISS}; it is also reached as the entry`]);
  });

  it("refuses a body with a start event of its own", () => {
    const nodes = fanLine().nodes.map((node) => (node.id === "work" ? { ...node, start: "manual.work" } : node));

    expect(fanProblems(fanLine({ nodes }))).toEqual([`${ITEM_MISS}; it is also reached by its own start event`]);
  });

  it("accepts a body two success edges of its source lead to", () => {
    expect(fanProblems(fanLine({ edges: [SPLIT_WORK!, SPLIT_WORK!, WORK_MERGE!, WORK_FAILED!, MERGE_DONE!] }))).toEqual([]);
  });

  it('accepts a body with a retry edge when it requires no "item"', () => {
    const line = retriedBodyLine();

    expect(problemsOf(line, { ...FAN_STATIONS, worker: itemlessWorker() })).toEqual([]);
  });

  it('accepts the edge from "merge" into a body that requires no "item"', () => {
    const line = fanLine({ edges: [...fanLine().edges, { from: "merge", to: "work", on: "failed", iterationMax: 1 }] });

    expect(problemsOf(line, { ...FAN_STATIONS, worker: itemlessWorker() })).toEqual([]);
  });

  it('accepts a body as the entry of the line when it requires no "item"', () => {
    const [split, ...rest] = fanLine().nodes;
    const line = fanLine({ entry: "work", nodes: [{ ...split!, start: "manual.split" }, ...rest] });

    expect(problemsOf(line, { ...FAN_STATIONS, worker: itemlessWorker() })).toEqual([]);
  });

  it('keeps "item" at a fan-out body as floor-filled', () => {
    const line = fanLine();

    expect(needCoverage(line.nodes[1]!, { name: "item", kind: "value" }, coverageContextOf(line, FAN_BODIES))).toEqual({ kind: "floor-filled" });
  });
});

describe("validateLine on start events", () => {
  function startLine(joinStart: string): LineBody {
    return lineOf(
      [{ id: "plan" }, { id: "join", start: joinStart }, { id: "use" }],
      [
        { from: "plan", to: "use", on: "success" },
        { from: "use", to: "join", on: "success" },
        { from: "join", to: "done", on: "success" },
        { from: "join", to: "done", on: "failed" },
      ],
    );
  }

  it('refuses "join" starting by "node.use.start", the default event of "use"', () => {
    expect(problemsOf(startLine("node.use.start"))).toContain(`nodes "join" and "use" both start by "node.use.start"`);
  });

  it('refuses two nodes that both name "manual.go" as their start', () => {
    const nodes = startLine("manual.go").nodes.map((node) => (node.id === "use" ? { ...node, start: "manual.go" } : node));

    expect(problemsOf({ ...startLine("manual.go"), nodes })).toContain(`nodes "join" and "use" both start by "manual.go"`);
  });

  it('accepts "join" starting by its own event "manual.join"', () => {
    expect(problemsOf(startLine("manual.join"))).toEqual([]);
  });
});

describe("validateLine on shapes whose run can still end as error", () => {
  it('accepts "use" requiring "draft" on the failed edge of the node that produces it', () => {
    const stations = { maker: agentStation([], [{ name: "draft", kind: "value" }]), user: agentStation([DRAFT]) };

    expect(problemsOf(makerFailsToUser(), stations)).toEqual([]);
  });

  it('accepts a fresh "draft" nothing produces after the person', () => {
    const line = lineOf(
      [{ id: "make", station: "maker" }, { id: "approve", station: "person" }, { id: "use", station: "user" }],
      [
        { from: "make", to: "approve", on: "always" },
        { from: "approve", to: "use", on: "always" },
        { from: "use", to: "done", on: "always" },
      ],
    );
    const stations = { maker: agentStation([], [{ name: "draft", kind: "value" }]), person: PERSON, user: agentStation([{ ...DRAFT, fresh: true }]) };

    expect(problemsOf(line, stations)).toEqual([]);
  });

  it('accepts a station named at the exit "done"', () => {
    const line: LineBody = { entry: "done", exit: "done", args: {}, nodes: [{ id: "done", station: "closer" }], edges: [] };

    expect(problemsOf(line, { closer: agentStation([]) })).toEqual([]);
  });

  it('accepts two edges from "read" to "done"', () => {
    const line = lineOf([{ id: "read" }], [{ from: "read", to: "done", on: "success" }, { from: "read", to: "done", on: "failed" }]);

    expect(problemsOf(line)).toEqual([]);
  });
});
