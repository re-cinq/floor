import { expect, it } from "vitest";
import { FAN_STATIONS, fanLine } from "@re-cinq/floor-assembly-lines";
import { REVIEWER_AGENT_DEFINITION, runScenarios } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore } from "./store-harness.fixtures.js";
import type { LineBody, Report, StationBody } from "./types.js";

const BASE_URL = "http://floor.test";

const POST_LINE: LineBody = {
  entry: "post",
  exit: "done",
  args: {},
  nodes: [{ id: "post", station: "poster" }, { id: "recap", station: "poster" }, { id: "done" }],
  edges: [
    { from: "post", to: "post", on: "again" },
    { from: "post", to: "post", on: "failed" },
    { from: "post", to: "recap", on: "success" },
    { from: "recap", to: "done", on: "success" },
  ],
};

const POSTER_STATION: StationBody = {
  kind: "agent",
  agentDefinition: "reviewer",
  conversation: "continue",
  outcomes: ["success", "again", "failed"],
  needs: [],
  produces: [],
};

describeOnEachStore("RunStore.openVisit on a continue station with no conversation key", (harness) => {
  const { store, definitions } = runScenarios(harness);

  async function startedRun(): Promise<string> {
    await definitions().put("line", "digest", POST_LINE);
    await definitions().put("station", "poster", POSTER_STATION);
    await definitions().put("agent_definition", "reviewer", REVIEWER_AGENT_DEFINITION);
    const { run } = await store().start({ lineId: "digest", repo: null, startItems: {} });

    return run.id;
  }

  async function reportedPost(runId: string, iteration: number, report: Report): Promise<string> {
    const { visit } = await store().openVisit(runId, "post", iteration);

    await store().report(visit.id, report);

    return visit.id;
  }

  async function conversationOf(visitId: string) {
    const brief = await harness.briefs().briefFor(visitId, BASE_URL);

    return brief!.conversation;
  }

  it("starts a new conversation when the only earlier visit failed, though it kept sha256-failed", async () => {
    const runId = await startedRun();
    await reportedPost(runId, 1, { outcome: "failed", error: "boom", sessionRef: "sha256-failed" });

    const { visit } = await store().openVisit(runId, "post", 2);

    expect(await conversationOf(visit.id)).toEqual({ mode: "new", save: true });
  });

  it("continues visit 1's conversation when visit 2 was closed as cancelled", async () => {
    const runId = await startedRun();
    const keptVisit = await reportedPost(runId, 1, { outcome: "again", sessionRef: "sha256-first" });
    await store().openVisit(runId, "post", 2);
    await store().cancel(runId, "not needed");
    await store().openVisitByHand(runId, "recap", "ana");

    const { visit } = await store().openVisitByHand(runId, "post", "ana");

    expect(await conversationOf(visit.id)).toEqual({ mode: "continue", visitId: keptVisit });
  });

  it("resumes sha256-first when visit 2 succeeded without a session", async () => {
    const runId = await startedRun();
    await reportedPost(runId, 1, { outcome: "again", sessionRef: "sha256-first" });
    await reportedPost(runId, 2, { outcome: "again" });

    const { visit } = await store().openVisit(runId, "post", 3);

    expect(visit).toMatchObject({ resumedFrom: "sha256-first" });
  });

  it("resumes sha256-second, the newer of two kept conversations", async () => {
    const runId = await startedRun();
    await reportedPost(runId, 1, { outcome: "again", sessionRef: "sha256-first" });
    await reportedPost(runId, 2, { outcome: "again", sessionRef: "sha256-second" });

    const { visit } = await store().openVisit(runId, "post", 3);

    expect(visit).toMatchObject({ resumedFrom: "sha256-second" });
  });

  it("resumes nothing on node recap when only node post kept a conversation", async () => {
    const runId = await startedRun();
    await reportedPost(runId, 1, { outcome: "success", sessionRef: "sha256-post" });

    const { visit } = await store().openVisit(runId, "recap", 1);

    expect(visit).toMatchObject({ resumedFrom: null });
  });

  it("resumes nothing in the second run when only the first run kept a conversation at post", async () => {
    await reportedPost(await startedRun(), 1, { outcome: "success", sessionRef: "sha256-first-run" });

    const { visit } = await store().openVisit(await startedRun(), "post", 1);

    expect(visit).toMatchObject({ resumedFrom: null });
  });
}, { needs: ["runs", "definitions", "briefs"] });

describeOnEachStore("RunStore.openVisit on a continue station inside a fan-out", (harness) => {
  const { store, definitions } = runScenarios(harness);

  async function splitInTwo(): Promise<string> {
    await definitions().put("line", "fan", fanLine());
    await definitions().put("station", "splitter", FAN_STATIONS.splitter!);
    await definitions().put("station", "merger", FAN_STATIONS.merger!);
    await definitions().put("station", "worker", { ...FAN_STATIONS.worker!, kind: "agent", agentDefinition: "reviewer", conversation: "continue" });
    await definitions().put("agent_definition", "reviewer", REVIEWER_AGENT_DEFINITION);
    const { run } = await store().start({ lineId: "fan", repo: null, startItems: {} });
    const { visit } = await store().openVisit(run.id, "split", 1);

    await store().report(visit.id, { outcome: "success", produced: { items: JSON.stringify(["a", "b"]) } });

    return run.id;
  }

  it("resumes branch 0's conversation on branch 1 when branch 0 reported before branch 1 opened", async () => {
    const runId = await splitInTwo();
    const first = await store().openVisit(runId, "work", 1, 0);
    await store().report(first.visit.id, { outcome: "success", produced: { result: "r0" }, sessionRef: "sha256-branch-0" });

    const { visit } = await store().openVisit(runId, "work", 1, 1);

    expect(visit).toMatchObject({ resumedFrom: "sha256-branch-0" });
  });
}, { needs: ["runs", "definitions"] });
