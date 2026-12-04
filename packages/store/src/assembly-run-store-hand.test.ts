import { describe, expect, it } from "vitest";
import { setupStoreFixture } from "./assembly-run-store.fixtures.js";
import type { LineBody, StationBody } from "./types.js";

const { store, definitions, events } = setupStoreFixture();

const PLAN_LINE: LineBody = {
  entry: "author",
  exit: "done",
  args: {},
  nodes: [
    { id: "author", station: "plan-author" },
    { id: "validate", station: "plan-validate", start: "manual.plan.validate" },
    { id: "done" },
  ],
  edges: [
    { from: "author", to: "done", on: "success" },
    { from: "validate", to: "author", on: "always" },
  ],
};

const AUTHOR_STATION: StationBody = { kind: "human", outcomes: ["success"], needs: [], produces: [], route: "/plans" };
const VALIDATE_STATION: StationBody = { kind: "service", outcomes: ["success"], needs: [], produces: [] };

async function startedPlanRun(): Promise<string> {
  await definitions().put("line", "plan", PLAN_LINE);
  await definitions().put("station", "plan-author", AUTHOR_STATION);
  await definitions().put("station", "plan-validate", VALIDATE_STATION);
  const { run } = await store().start({ lineId: "plan", repo: "r", startItems: {} });

  return run.id;
}

async function runWaitingOnAuthor(): Promise<string> {
  const runId = await startedPlanRun();

  await store().openVisit(runId, "author", 1);

  return runId;
}

async function validatedByHand() {
  const runId = await runWaitingOnAuthor();
  const opened = await store().openVisitByHand(runId, "validate", "ana");
  const visits = await store().visits(runId);
  const run = await store().get(runId);

  return { runId, opened, visits, run };
}

async function eventNames(runId: string): Promise<string[]> {
  const runEvents = await events().listByRun(runId);

  return runEvents.map((event) => event.name);
}

describe("AssemblyRunStore.start", () => {
  it("posts the entry node's start event at iteration 1", async () => {
    const runId = await runWaitingOnAuthor();
    const runEvents = await events().listByRun(runId);
    const entryStart = runEvents.find((event) => event.name === "node.author.start");

    expect(entryStart?.payload).toEqual({ runId, nodeId: "author", iteration: 1 });
  });
});

describe("AssemblyRunStore.openVisit", () => {
  it("refuses iteration 2 of author while its iteration 1 visit is open", async () => {
    const runId = await runWaitingOnAuthor();

    await expect(store().openVisit(runId, "author", 2)).rejects.toThrow(new Error('node "author" already has an open visit, iteration 1'));
  });

  it("opens no second visit of author when iteration 2 is refused", async () => {
    const runId = await runWaitingOnAuthor();

    await store().openVisit(runId, "author", 2).catch(() => undefined);
    const visits = await store().visits(runId);

    expect(visits.map((visit) => visit.iteration)).toEqual([1]);
  });

  it("opens one visit of author when iterations 2 and 3 are started at the same time", async () => {
    const runId = await startedPlanRun();

    await Promise.allSettled([store().openVisit(runId, "author", 2), store().openVisit(runId, "author", 3)]);
    const visits = await store().visits(runId);

    expect(visits.filter((visit) => visit.nodeId === "author" && !visit.report)).toHaveLength(1);
  });
});

describe("AssemblyRunStore.openVisitByHand", () => {
  it("closes the run's open human visit as cancelled", async () => {
    const { visits } = await validatedByHand();

    expect(visits.map((visit) => visit.report?.outcome ?? null)).toEqual(["cancelled", null]);
  });

  it("leaves the open run's service visit open when a person starts another node", async () => {
    const runId = await startedPlanRun();

    await store().openVisitByHand(runId, "validate", "ana");
    await store().openVisitByHand(runId, "author", "ben");
    const visits = await store().visits(runId);

    expect(visits.map((visit) => ({ nodeId: visit.nodeId, outcome: visit.report?.outcome ?? null }))).toEqual([
      { nodeId: "validate", outcome: null },
      { nodeId: "author", outcome: null },
    ]);
  });

  it("records who asked on the visit it opens", async () => {
    const { opened } = await validatedByHand();

    expect(opened.visit).toMatchObject({ nodeId: "validate", iteration: 1, requestedBy: "ana" });
  });

  it("leaves the run open", async () => {
    const { run } = await validatedByHand();

    expect(run!.finishedAt).toBeNull();
  });

  it("dispatches a service station under its own name", async () => {
    const { runId } = await validatedByHand();
    const runEvents = await events().listByRun(runId);
    const dispatch = runEvents.find((event) => event.name === "station_run.dispatch");

    expect(dispatch?.tags).toEqual(["station:plan-validate"]);
  });

  it("returns the node's already-open visit on a redelivered start", async () => {
    const { runId, opened } = await validatedByHand();

    const again = await store().openVisitByHand(runId, "validate", "ana");

    expect({ id: again.visit.id, created: again.created }).toEqual({ id: opened.visit.id, created: false });
  });

  it("hands back to the human node at its next iteration once the hand-run node reports", async () => {
    const { runId, opened } = await validatedByHand();

    await store().report(opened.visit.id, { outcome: "success" });
    const runEvents = await events().listByRun(runId);

    expect(runEvents.at(-1)).toMatchObject({ name: "node.author.start", payload: { nodeId: "author", iteration: 2 } });
  });
});

describe("AssemblyRunStore.nodeStartedBy", () => {
  it("finds a node by the start name its line gives it", async () => {
    const runId = await runWaitingOnAuthor();

    expect(await store().nodeStartedBy(runId, "manual.plan.validate")).toBe("validate");
  });

  it("finds a node by the default start name", async () => {
    const runId = await runWaitingOnAuthor();

    expect(await store().nodeStartedBy(runId, "node.author.start")).toBe("author");
  });

  it("returns null for an event that starts no node in this line", async () => {
    const runId = await runWaitingOnAuthor();

    expect(await store().nodeStartedBy(runId, "github.pull_request.closed")).toBeNull();
  });
});

describe("AssemblyRunStore.fail", () => {
  it("settles the run as error with the reason", async () => {
    const runId = await runWaitingOnAuthor();

    const run = await store().fail(runId, "node can never open");

    expect(run).toMatchObject({ outcome: "error", reason: "node can never open" });
  });

  it("posts internal.run.settled", async () => {
    const runId = await runWaitingOnAuthor();

    await store().fail(runId, "node can never open");

    expect(await eventNames(runId)).toContain("internal.run.settled");
  });
});

describe("AssemblyRunStore.cancel", () => {
  it("posts internal.run.settled", async () => {
    const runId = await runWaitingOnAuthor();

    await store().cancel(runId, "not needed");

    expect(await eventNames(runId)).toContain("internal.run.settled");
  });
});

describe("AssemblyRunStore.cancel event payload", () => {
  it("tells a settled run's value arguments, and none of its files", async () => {
    await definitions().put("line", "plan", PLAN_LINE);
    await definitions().put("station", "plan-author", AUTHOR_STATION);
    const startItems = {
      task_id: { kind: "value", ref: "42", by: "start" },
      plan: { kind: "file", ref: "sha256-plan", by: "start" },
    } as const;
    const { run } = await store().start({ lineId: "plan", repo: "r", startItems });

    await store().cancel(run.id, "not needed");
    const settled = (await events().listByRun(run.id)).find((event) => event.name === "internal.run.settled");
    const { args } = settled!.payload as { args: Record<string, string> };

    expect(args).toEqual({ task_id: "42" });
  });
});

describe("AssemblyRunStore.report on a run already ended", () => {
  async function reportedAfterCancel() {
    const runId = await runWaitingOnAuthor();
    const [authorVisit] = await store().visits(runId);

    await store().cancel(runId, "not needed");
    const visit = await store().report(authorVisit!.id, { outcome: "success" });

    return { runId, visit };
  }

  it("still records the late report", async () => {
    const { visit } = await reportedAfterCancel();

    expect(visit.report).toEqual({ outcome: "success" });
  });

  it("keeps the run's outcome", async () => {
    const { runId } = await reportedAfterCancel();
    const run = await store().get(runId);

    expect(run!.outcome).toBe("cancelled");
  });
});
