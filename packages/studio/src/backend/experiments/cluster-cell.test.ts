import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { CollectionOverlay, Experiment } from "@re-cinq/floor-pipeline";
import { SERVICE_TOKEN, START_SHA, claimNextVisit, postVisitRecords, reportVisit, startMemoryClusterFloor } from "../experiment-run-cell-cluster.fixtures.js";
import { clusterOverlayOf } from "./cluster-overlay.js";
import { startClusterCell, type ClusterCellStart } from "./cluster-cell.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((stop) => stop()));
});

const narrowed = {
  agents: new Map([["worker", { source: "collection-new", settings: { model: "m", image: "i", timeout_minutes: 5, prompt: "Work {ticket}." } }]]),
  pipelines: [
    {
      line: { id: "flow", body: { entry: "work", exit: "done", args: { ticket: { kind: "file" }, repo: { kind: "git", subject: true } }, nodes: [{ id: "work", station: "worker" }, { id: "done" }], edges: [{ from: "work", to: "done", on: "success" }] } },
      files: {},
      stations: [{ id: "worker", body: { kind: "agent", agentDefinition: "worker", outcomes: ["success"], needs: [{ name: "ticket", kind: "file" }, { name: "repo", kind: "git" }], produces: [] } }],
      agentDefinitions: [],
      schedules: [],
      archive: { lines: [], stations: [], agentDefinitions: [], schedules: [] },
    },
  ],
} as unknown as Pick<CollectionOverlay, "agents" | "pipelines">;

function startOf(url: string, folder: string): ClusterCellStart {
  const ticket = join(folder, "ticket.md");

  writeFileSync(ticket, "Fix it.");
  const experiment = { id: "alpha", line: "flow", station: "work", arms: [] } as unknown as Experiment;

  return {
    floor: { url, token: SERVICE_TOKEN },
    floorName: "prod",
    clusterId: "east",
    overlay: clusterOverlayOf(narrowed, experiment, { model: "claude-haiku-5-5" }, "east"),
    lineId: "experiment--alpha--work",
    asked: {
      ticket: { kind: "file", ref: ticket, by: "studio" },
      repo: { kind: "git", ref: "github.com/acme/widgets@main", sha: START_SHA, by: "studio" },
      experiment_branch: { kind: "value", ref: "experiments/alpha/v/t-1/claude-haiku-5-5/rep-1", by: "studio" },
    },
    cell: { task: "t-1", arm: "claude-haiku-5-5", replicate: 1, permission: "bypass" },
    fingerprint: { station_version: "v", model: "claude-haiku-5-5", start_sha: START_SHA },
    resultFolder: join(folder, "cell"),
    unreachable: { limitMs: 50, probeMs: 10 },
  };
}

describe("startClusterCell", () => {
  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#running-on-a-cluster
  it("starts the run with the subject at start_sha and the branch, and writes the cell from the visit's report and records", async () => {
    const { client, url } = await startMemoryClusterFloor(cleanups);
    const folder = mkdtempSync(join(tmpdir(), "cluster-cell-"));
    const ticket = join(folder, "ticket.md");

    writeFileSync(ticket, "Fix it.");
    const experiment = { id: "alpha", line: "flow", station: "work", arms: [] } as unknown as Experiment;
    const resultFolder = join(folder, "cell");
    const { run, stored } = await startClusterCell({
      floor: { url, token: SERVICE_TOKEN },
      floorName: "prod",
      clusterId: "east",
      overlay: clusterOverlayOf(narrowed, experiment, { model: "claude-haiku-5-5" }, "east"),
      lineId: "experiment--alpha--work",
      asked: {
        ticket: { kind: "file", ref: ticket, by: "studio" },
        repo: { kind: "git", ref: "github.com/acme/widgets@main", sha: START_SHA, by: "studio" },
        experiment_branch: { kind: "value", ref: "experiments/alpha/v/t-1/claude-haiku-5-5/rep-1", by: "studio" },
      },
      cell: { task: "t-1", arm: "claude-haiku-5-5", replicate: 1, permission: "bypass" },
      fingerprint: { station_version: "v", model: "claude-haiku-5-5", start_sha: START_SHA },
      resultFolder,
    });
    const claimed = await claimNextVisit(client);

    await postVisitRecords(url, claimed.visitId, [
      { kind: "turn", body: { text: "first-turn" } },
      { kind: "llm_call", body: { costUsd: 0.5, turns: 2, usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 3 } } },
    ]);
    await reportVisit(client, claimed, { outcome: "success" });
    await stored;
    const cell = JSON.parse(readFileSync(join(resultFolder, "cell.json"), "utf8")) as Record<string, unknown>;

    expect({
      run: run === claimed.runId,
      state: cell.state,
      outcome: cell.outcome,
      exit: cell.exit_code,
      cost: cell.cost_usd,
      turns: cell.turns,
      tokens: cell.tokens,
      cli: (cell.fingerprint as Record<string, unknown>).cli_version,
      runsOn: cell.runs_on,
      transcript: readFileSync(join(resultFolder, "transcript.jsonl"), "utf8").includes("first-turn"),
    }).toEqual({
      run: true,
      state: "done",
      outcome: "success",
      exit: null,
      cost: 0.5,
      turns: 2,
      tokens: { input: 15, output: 3 },
      cli: "cluster:east",
      runsOn: { floor: "prod", cluster: "east", run, visit: claimed.visitId },
      transcript: true,
    });
  });

  // eslint-disable-next-line re-lint/max-comment-lines -- the traceability annotation
  // lore:validates docs/experiments.md#running-on-a-cluster
  it("writes an error cell naming the floor when the floor stays unreachable after the run started", async () => {
    const { client, url, floor } = await startMemoryClusterFloor(cleanups);
    const folder = mkdtempSync(join(tmpdir(), "cluster-cell-gone-"));
    const { stored } = await startClusterCell(startOf(url, folder));

    await claimNextVisit(client);
    await floor.stop();
    await stored;
    const cell = JSON.parse(readFileSync(join(folder, "cell", "cell.json"), "utf8")) as Record<string, unknown>;

    expect({ state: cell.state, reason: cell.reason }).toEqual({ state: "error", reason: "floor prod could not be reached for 2 minutes while the cell ran" });
  });
});
