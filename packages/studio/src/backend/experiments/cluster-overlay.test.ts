import { describe, expect, it } from "vitest";
import type { CollectionOverlay, Experiment } from "@re-cinq/floor-pipeline";
import { CLUSTER_PUSH_PARAGRAPH, clusterOverlayOf } from "./cluster-overlay.js";

type Narrowed = Pick<CollectionOverlay, "agents" | "pipelines">;

const experiment = { id: "alpha", line: "flow", station: "work", arms: [] } as unknown as Experiment;
const arm = { model: "GPT 6.1", effort: "high" };

const narrowed = (): Narrowed =>
  ({
    agents: new Map([["worker", { source: "collection-new", settings: { model: "m", image: "i", timeout_minutes: 5, config: { keep: 1 }, prompt: "Work {ticket}." } }]]),
    pipelines: [
      {
        line: {
          id: "flow",
          body: {
            entry: "work",
            exit: "done",
            args: { ticket: { kind: "file" }, repo: { kind: "git", subject: true }, other: { kind: "value" } },
            nodes: [{ id: "work", station: "worker" }, { id: "polish", station: "polisher" }, { id: "done" }],
            edges: [{ from: "work", to: "polish", on: "success" }],
          },
        },
        files: {},
        stations: [
          { id: "worker", body: { kind: "agent", agentDefinition: "worker", outcomes: ["success", "failed"], needs: [{ name: "ticket", kind: "file" }, { name: "repo", kind: "git" }], produces: [] } },
          { id: "polisher", body: { kind: "agent", agentDefinition: "polisher", outcomes: ["success"], needs: [], produces: [] } },
        ],
        agentDefinitions: [],
        schedules: [],
        archive: { lines: [], stations: [], agentDefinitions: [], schedules: [] },
      },
    ],
  }) as unknown as Narrowed;

describe("clusterOverlayOf", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#running-on-a-cluster
  it("narrows the pack to one one-node line and one agent copy carrying the arm's recipe", () => {
    const { agents, pipelines } = clusterOverlayOf(narrowed(), experiment, arm, "c1");

    expect({ agents: [...agents.keys()], lines: pipelines.length }).toEqual({ agents: ["worker--gpt-6-1--high"], lines: 1 });
  });

  it("gives the agent copy the arm's model, effort, cluster tag and the push paragraph", () => {
    const { agents } = clusterOverlayOf(narrowed(), experiment, arm, "c1");

    expect(agents.get("worker--gpt-6-1--high")?.settings).toEqual({
      model: "GPT 6.1",
      image: "i",
      timeout_minutes: 5,
      tags: ["cluster:c1"],
      config: { keep: 1, effort: "high" },
      prompt: `Work {ticket}.\n\n${CLUSTER_PUSH_PARAGRAPH}\n`,
    });
  });

  it("makes the line one node with the station's outcomes ending the run, and the branch as one more arg", () => {
    const { pipelines } = clusterOverlayOf(narrowed(), experiment, arm, "c1");

    expect(pipelines[0].line).toEqual({
      id: "experiment--alpha--work",
      body: {
        entry: "work",
        exit: "done",
        fail: "failed",
        args: { ticket: { kind: "file" }, repo: { kind: "git", subject: true }, experiment_branch: { kind: "value" } },
        nodes: [{ id: "work", station: "worker" }, { id: "done" }, { id: "failed" }],
        edges: [
          { from: "work", to: "done", on: "success" },
          { from: "work", to: "failed", on: "failed" },
        ],
      },
    });
  });

  it("makes the station need the branch and write the subject git", () => {
    const { pipelines } = clusterOverlayOf(narrowed(), experiment, arm, "c1");

    expect(pipelines[0].stations).toEqual([
      {
        id: "worker",
        body: {
          kind: "agent",
          agentDefinition: "worker--gpt-6-1--high",
          outcomes: ["success", "failed"],
          needs: [{ name: "ticket", kind: "file" }, { name: "repo", kind: "git", access: "write" }, { name: "experiment_branch", kind: "value" }],
          produces: [],
        },
      },
    ]);
  });

  it("leaves the agent's name without an effort suffix when the arm has none", () => {
    expect([...clusterOverlayOf(narrowed(), experiment, { model: "m" }, "c1").agents.keys()]).toEqual(["worker--m"]);
  });
});
