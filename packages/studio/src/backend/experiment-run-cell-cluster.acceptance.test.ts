import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { FloorClient } from "@re-cinq/floor-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CellResult } from "../protocol.js";
import { collectionView } from "./collection-view.js";
import { NEWLINE, sendRequest } from "./experiment-run-cell.fixtures.js";
import { stationVersionOf } from "./experiments/station-version.js";
import {
  CLUSTER_FLOOR_NAME,
  CLUSTER_ID,
  PUSH_PARAGRAPH,
  START_SHA,
  briefForVisit,
  claimNextVisit,
  clusterCollectionFiles,
  getRun,
  listAgentDefinitions,
  listLines,
  listRuns,
  listStations,
  openClusterRig,
  openStudioAgainstFloor,
  postVisitRecords,
  reportVisit,
  runAndClaimClusterCell,
  runCellRequest,
  singleNodeLineFiles,
  startMemoryClusterFloor,
  uploadBlob,
  waitForCellFrame,
  writeClusterExperiment,
} from "./experiment-run-cell-cluster.fixtures.js";
import { vacantPort } from "../shell/vacant-port.fixtures.js";
import { closeStartedStudios } from "./studio.fixtures.js";

const TEN_MINUTES_MS = 600_000;
const TWO_MINUTES_MS = 120_000;
const SHORT_TIMEOUT_MS = 50;
const FIRST_CALL_COST = 0.15;
const SECOND_CALL_COST = 0.25;
const EXPECTED_COST_USD = 0.4;
const EXPECTED_TURNS = 3;
const EXPECTED_TOKENS_IN = 330;
const EXPECTED_TOKENS_OUT = 70;
const FIRST_INPUT_TOKENS = 100;
const FIRST_CACHE_READ = 20;
const FIRST_OUTPUT_TOKENS = 30;
const SECOND_INPUT_TOKENS = 200;
const SECOND_CACHE_CREATE = 10;
const SECOND_OUTPUT_TOKENS = 40;
const EXPECTED_ARM_AGENT_COUNT = 3;
const COST_PRECISION = 5;

const scratches: string[] = [];
const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await closeStartedStudios();
  await Promise.all(cleanups.splice(0).map((stop) => stop()));
  for (const folder of scratches.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function shortenLongTimeouts(thresholdMs: number): void {
  const realSetTimeout = globalThis.setTimeout;

  vi.spyOn(globalThis, "setTimeout").mockImplementation(((callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) =>
    realSetTimeout(callback, typeof delay === "number" && delay >= thresholdMs ? SHORT_TIMEOUT_MS : delay, ...args)) as typeof setTimeout);
}

function assertNotRefused(reply: Record<string, unknown>, label: string): void {
  if (reply.type === "refused") throw new Error(`${label} refused: ${String(reply.reason)}`);
}

async function inspectCopyOnFloor(floorClient: FloorClient, copyId: string) {
  const agents = await listAgentDefinitions(floorClient);
  const found = agents.find(({ id }) => id === copyId);

  if (!found) return { copyFound: false };
  const { settings } = found.body;
  const config = settings.config as Record<string, unknown> | undefined;
  const trimmedPrompt = settings.prompt.trimEnd();

  return {
    copyFound: true,
    model: settings.model,
    effort: config?.effort,
    tags: settings.tags,
    endsWithPush: trimmedPrompt.endsWith(PUSH_PARAGRAPH),
    promptHash: createHash("sha256").update(settings.prompt).digest("hex"),
  };
}

function summarizeNeeds(brief: Awaited<ReturnType<typeof briefForVisit>>) {
  if (!brief) return null;
  const ticketNeed = brief.needs.find((need) => need.name === "ticket");

  return {
    gitNeed: summarizeGitNeed(brief.needs),
    branchNeed: brief.needs.find((need) => need.name === "experiment_branch"),
    ticketIsBlob: ticketNeed?.kind === "file" && ticketNeed.url.includes("/blobs/sha256-"),
  };
}

function summarizeGitNeed(needs: NonNullable<Awaited<ReturnType<typeof briefForVisit>>>["needs"]) {
  const gitNeed = needs.find((need) => need.name === "repo");

  return gitNeed?.kind === "git"
    ? { kind: gitNeed.kind, ref: gitNeed.ref, access: gitNeed.access, isGithubRepo: gitNeed.repoUrl.startsWith("https://github.com/acme/widgets") }
    : null;
}

describe("Experiment cluster execution acceptance", () => {
  it("applies only one line and one agent copy per arm, leaving the rest of the pack off the floor", async () => {
    const rig = await openClusterRig(scratches, cleanups, clusterCollectionFiles(singleNodeLineFiles("other")));

    writeClusterExperiment(rig.dir, { arms: [{ model: "claude-haiku-5-5" }] });
    const { claimed } = await runAndClaimClusterCell(rig, { id: "c1", experimentId: "alpha", task: "t-1", arm: "claude-haiku-5-5" });
    const [lines, stations, agents] = await Promise.all([
      listLines(rig.floorRig.client),
      listStations(rig.floorRig.client),
      listAgentDefinitions(rig.floorRig.client),
    ]);

    await reportVisit(rig.floorRig.client, claimed, { outcome: "success" });
    await waitForCellFrame(rig.client, "alpha");

    expect({ lineIds: lines.map(({ id }) => id), stationCount: stations.length, agentIds: agents.map(({ id }) => id) }).toEqual({
      lineIds: ["experiment--alpha--work"],
      stationCount: 1,
      agentIds: ["worker--claude-haiku-5-5"],
    });
  });

  it("writes the arm model, effort, cluster tag, and push paragraph onto the agent copy while keeping the pack file and station version unchanged", async () => {
    const rig = await openClusterRig(scratches, cleanups);

    writeClusterExperiment(rig.dir, { arms: [{ model: "Claude.Sonnet.4_5", effort: "high" }] });
    const { claimed } = await runAndClaimClusterCell(rig, { id: "c2", experimentId: "alpha", task: "t-1", arm: "Claude.Sonnet.4_5-high" });

    await reportVisit(rig.floorRig.client, claimed, { outcome: "success" });
    const inspected = await inspectCopyOnFloor(rig.floorRig.client, "worker--claude-sonnet-4-5--high");
    const cell = await waitForCellFrame(rig.client, "alpha");
    const fingerprint = cell.fingerprint as CellResult["fingerprint"];
    const localVersion = stationVersionOf(collectionView(clusterCollectionFiles(), { hostKeys: [], groups: [] }), "flow", "work");
    const agentFile = join(rig.dir, "flow", "agents", "worker.md");

    expect({
      copyFound: inspected.copyFound,
      model: inspected.model,
      effort: inspected.effort,
      tags: inspected.tags,
      endsWithPush: inspected.endsWithPush,
      promptShaMatchesCopy: fingerprint.prompt_sha256 === inspected.promptHash,
      stationVersion: fingerprint.station_version,
      cliVersion: fingerprint.cli_version,
      packFileUnchanged: readFileSync(agentFile, "utf8") === clusterCollectionFiles().find((file) => file.path === "flow/agents/worker.md")?.text,
    }).toEqual({
      copyFound: true,
      model: "Claude.Sonnet.4_5",
      effort: "high",
      tags: [`cluster:${CLUSTER_ID}`],
      endsWithPush: true,
      promptShaMatchesCopy: true,
      stationVersion: localVersion,
      cliVersion: `cluster:${CLUSTER_ID}`,
      packFileUnchanged: true,
    });
  });

  it("fills ${AGENT_IMAGE} in the agent copy from Studio's own environment", async () => {
    vi.stubEnv("AGENT_IMAGE", "registry.example.com/agent:1");
    const files = clusterCollectionFiles().map((file) =>
      file.path === "flow/agents/worker.md" ? { ...file, text: file.text.replace(/^image: .*$/m, () => "image: ${AGENT_IMAGE}") } : file);
    const rig = await openClusterRig(scratches, cleanups, files);

    writeClusterExperiment(rig.dir);
    const { claimed } = await runAndClaimClusterCell(rig, { id: "env1", experimentId: "alpha", task: "t-1", arm: "claude-haiku-5-5" });

    await reportVisit(rig.floorRig.client, claimed, { outcome: "success" });
    await waitForCellFrame(rig.client, "alpha");
    const agents = await listAgentDefinitions(rig.floorRig.client);

    expect(agents.map(({ id, body }) => ({ id, image: body.settings.image }))).toEqual([{ id: "worker--claude-haiku-5-5", image: "registry.example.com/agent:1" }]);
  });

  it("creates distinct agent ids for different models and for two efforts of the same model", async () => {
    const rig = await openClusterRig(scratches, cleanups);

    writeClusterExperiment(rig.dir, {
      arms: [{ model: "claude-haiku-5-5" }, { model: "gpt-6", effort: "low" }, { model: "gpt-6", effort: "high" }],
      parallel: 1,
    });
    assertNotRefused(await sendRequest(rig.client, { id: "s3", type: "experiment.start", experiment_id: "alpha", permission: "bypass" }), "experiment.start");

    for (let index = 0; index < EXPECTED_ARM_AGENT_COUNT; index++) {
      const claimed = await claimNextVisit(rig.floorRig.client);

      await reportVisit(rig.floorRig.client, claimed, { outcome: "success" });
      await waitForCellFrame(rig.client, "alpha");
    }

    const agents = await listAgentDefinitions(rig.floorRig.client);

    expect(agents.map(({ id }) => id).sort()).toEqual(["worker--claude-haiku-5-5", "worker--gpt-6--high", "worker--gpt-6--low"]);
  });

  it("gives the visit brief the git need at start_sha with write access and experiment_branch holding the cell branch", async () => {
    const rig = await openClusterRig(scratches, cleanups);

    writeClusterExperiment(rig.dir, { arms: [{ model: "claude-haiku-5-5" }] });
    const { claimed } = await runAndClaimClusterCell(rig, { id: "c4", experimentId: "alpha", task: "t-1", arm: "claude-haiku-5-5" });
    const summarized = summarizeNeeds(await briefForVisit(rig.floorRig, claimed.visitId));

    await reportVisit(rig.floorRig.client, claimed, { outcome: "success" });
    const cell = await waitForCellFrame(rig.client, "alpha");
    const { station_version: version } = cell.fingerprint as CellResult["fingerprint"];

    expect(summarized).toEqual({
      gitNeed: { kind: "git", ref: START_SHA, access: "write", isGithubRepo: true },
      branchNeed: { name: "experiment_branch", kind: "value", value: `experiments/alpha/${version}/t-1/claude-haiku-5-5/rep-1` },
      ticketIsBlob: true,
    });
  });

  it("writes a done cell.json with summed llm_call cost, tokens, turns, runs_on, and ordered transcript.jsonl", async () => {
    const rig = await openClusterRig(scratches, cleanups);

    writeClusterExperiment(rig.dir, { arms: [{ model: "claude-haiku-5-5" }] });
    const { claimed } = await runAndClaimClusterCell(rig, { id: "c5", experimentId: "alpha", task: "t-1", arm: "claude-haiku-5-5" });
    const draftHash = await uploadBlob(rig.floorRig.client, `# Draft${NEWLINE}Done.${NEWLINE}`);

    await postVisitRecords(rig.floorRig.url, claimed.visitId, [
      { kind: "log", body: { line: "record-1-started" } },
      { kind: "turn", body: { type: "assistant", message: { content: "record-2-turn" } } },
      { kind: "llm_call", body: { costUsd: FIRST_CALL_COST, turns: 1, usage: { input_tokens: FIRST_INPUT_TOKENS, cache_read_input_tokens: FIRST_CACHE_READ, output_tokens: FIRST_OUTPUT_TOKENS } } },
      { kind: "turn", body: { type: "assistant", message: { content: "record-4-turn" } } },
      { kind: "turn", body: { type: "assistant", message: { content: "record-5-turn" } } },
      { kind: "llm_call", body: { costUsd: SECOND_CALL_COST, turns: 2, usage: { input_tokens: SECOND_INPUT_TOKENS, cache_creation_input_tokens: SECOND_CACHE_CREATE, output_tokens: SECOND_OUTPUT_TOKENS } } },
    ]);
    await reportVisit(rig.floorRig.client, claimed, { outcome: "success", produced: { draft: draftHash } });

    const cell = await waitForCellFrame(rig.client, "alpha");
    const { station_version: version } = cell.fingerprint as CellResult["fingerprint"];
    const folder = join(rig.dir, "experiments", "alpha", "cells", version, "t-1", "claude-haiku-5-5", "rep-1");
    const storedCell = JSON.parse(readFileSync(join(folder, "cell.json"), "utf8")) as Record<string, unknown>;
    const transcript = readFileSync(join(folder, "transcript.jsonl"), "utf8");
    const firstIndex = transcript.indexOf("record-1-started");
    const middleIndex = transcript.indexOf("record-2-turn");

    expect({
      costUsd: Number((storedCell.cost_usd as number | undefined)?.toFixed(COST_PRECISION)),
      state: storedCell.state,
      outcome: storedCell.outcome,
      exitCode: storedCell.exit_code,
      produced: storedCell.produced,
      turns: storedCell.turns,
      tokens: storedCell.tokens,
      runsOn: storedCell.runs_on,
      orderedTranscript: firstIndex >= 0 && firstIndex < middleIndex && middleIndex < transcript.indexOf("record-5-turn"),
    }).toEqual({
      costUsd: EXPECTED_COST_USD,
      state: "done",
      outcome: "success",
      exitCode: null,
      produced: [{ name: "draft", found: true }],
      turns: EXPECTED_TURNS,
      tokens: { input: EXPECTED_TOKENS_IN, output: EXPECTED_TOKENS_OUT },
      runsOn: { floor: CLUSTER_FLOOR_NAME, cluster: CLUSTER_ID, run: claimed.runId, visit: claimed.visitId },
      orderedTranscript: true,
    });
  });

  it("records an error cell with a reason when the floor run is cancelled without a report, not counting it as failed", async () => {
    const rig = await openClusterRig(scratches, cleanups);

    writeClusterExperiment(rig.dir, { arms: [{ model: "claude-haiku-5-5" }] });
    const { claimed } = await runAndClaimClusterCell(rig, { id: "c6", experimentId: "alpha", task: "t-1", arm: "claude-haiku-5-5" });
    const { runs } = rig.floorRig.client;

    await runs.cancel(claimed.runId, "stopped from floor");
    const cell = await waitForCellFrame(rig.client, "alpha");
    const results = await sendRequest(rig.client, { id: "res6", type: "experiment.results", experiment_id: "alpha" });

    expect({
      state: cell.state,
      outcome: cell.outcome,
      hasReason: typeof cell.reason === "string" && cell.reason.length > 0,
      resultStates: ((results.result as { cells: Array<{ state: string; outcome?: string }> }).cells).map(({ state, outcome }) => ({ state, outcome })),
    }).toEqual({
      state: "error",
      outcome: undefined,
      hasReason: true,
      resultStates: [{ state: "error", outcome: undefined }],
    });
  });

  it("records an error cell when a visit is not claimed within the claim limit", async () => {
    shortenLongTimeouts(TEN_MINUTES_MS);
    const rig = await openClusterRig(scratches, cleanups);

    writeClusterExperiment(rig.dir, { arms: [{ model: "claude-haiku-5-5" }] });
    assertNotRefused(await runCellRequest(rig.client, "c7", { experimentId: "alpha", task: "t-1", arm: "claude-haiku-5-5" }), "experiment.run_cell");
    const cell = await waitForCellFrame(rig.client, "alpha");

    expect({ state: cell.state, hasReason: typeof cell.reason === "string" && cell.reason.length > 0 }).toEqual({ state: "error", hasReason: true });
  });

  it("cancels the floor run with experiment cancelled and writes no cell.json on experiment.cancel", async () => {
    const rig = await openClusterRig(scratches, cleanups);

    writeClusterExperiment(rig.dir, { arms: [{ model: "claude-haiku-5-5" }] });
    assertNotRefused(await sendRequest(rig.client, { id: "s8", type: "experiment.start", experiment_id: "alpha", permission: "bypass" }), "experiment.start");
    const claimed = await claimNextVisit(rig.floorRig.client);
    const cancelReply = await sendRequest(rig.client, { id: "can8", type: "experiment.cancel", experiment_id: "alpha" });
    const run = await getRun(rig.floorRig.client, claimed.runId);
    const cellsDir = join(rig.dir, "experiments", "alpha", "cells");
    const cellFiles = existsSync(cellsDir) ? readdirSync(cellsDir, { recursive: true }).filter((name) => String(name).endsWith("cell.json")) : [];

    expect({ cancelType: cancelReply.type, runOutcome: run?.outcome, runReason: run?.reason, cellFiles }).toEqual({
      cancelType: "result",
      runOutcome: "cancelled",
      runReason: "experiment cancelled",
      cellFiles: [],
    });
  });

  it("reports a validate problem when the pack already defines experiment--<id>--<station>", async () => {
    const rig = await openClusterRig(scratches, cleanups, clusterCollectionFiles(singleNodeLineFiles("experiment--alpha--work")));
    const { experiment } = writeClusterExperiment(rig.dir, { arms: [{ model: "claude-haiku-5-5" }] });
    const validated = await sendRequest(rig.client, { id: "v9", type: "experiment.validate", experiment });

    expect((validated.result as { problems: string[] }).problems).toContain("experiment--alpha--work is already in the pack");
  });

  it("records an error cell naming the floor when the floor is unreachable", async () => {
    shortenLongTimeouts(TWO_MINUTES_MS);
    const floorRig = await startMemoryClusterFloor(cleanups);
    const deadUrl = `http://127.0.0.1:${await vacantPort()}`;
    const rig = await openStudioAgainstFloor(scratches, floorRig, clusterCollectionFiles(), deadUrl);

    writeClusterExperiment(rig.dir, { arms: [{ model: "claude-haiku-5-5" }] });
    assertNotRefused(await runCellRequest(rig.client, "c10", { experimentId: "alpha", task: "t-1", arm: "claude-haiku-5-5" }), "experiment.run_cell");
    const cell = await waitForCellFrame(rig.client, "alpha");

    expect({
      state: cell.state,
      namesFloor: typeof cell.reason === "string" && cell.reason.includes(CLUSTER_FLOOR_NAME),
      floorRunsLeft: await listRuns(deadUrl).catch(() => []),
    }).toEqual({ state: "error", namesFloor: true, floorRunsLeft: [] });
  });
});
