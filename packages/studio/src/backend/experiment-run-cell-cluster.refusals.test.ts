import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createMemoryStores } from "@floor/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sendRequest } from "./experiment-run-cell.fixtures.js";
import {
  FLOOR_TOKEN_ENV,
  clusterCollectionFiles,
  openClusterRig,
  openStudioAgainstFloor,
  runCellRequest,
  singleNodeLineFiles,
  startMemoryClusterFloor,
  writeClusterExperiment,
} from "./experiment-run-cell-cluster.fixtures.js";
import { cellFilesOf, errorSummaryOf, floorContentsOf, runCellToItsFrame, serverAnsweringEmptyObjects, tearDownClusterRigs } from "./experiment-run-cell-cluster-refusals.fixtures.js";

const SECRET_TEXT = "a file outside the experiment folder\n";
const EMPTY_FLOOR = { lines: [], agents: [], runs: [] };
const FLOOR_ERROR = { state: "error", outcome: undefined, namesFloor: true };

const scratches: string[] = [];
const cleanups: Array<() => Promise<void>> = [];

afterEach(() => tearDownClusterRigs(scratches, cleanups));

describe("a cluster cell whose floor does not accept Studio or is no floor", () => {
  it("gives an error cell naming the floor and applies and starts nothing when token_env holds a made-up token", async () => {
    const rig = await openClusterRig(scratches, cleanups);

    vi.stubEnv(FLOOR_TOKEN_ENV, "made-up-token");
    const { reply, cell } = await runCellToItsFrame(rig, "tok1");

    expect({ replyType: reply.type, ...errorSummaryOf(cell), floor: await floorContentsOf(rig) }).toEqual({ replyType: "result", ...FLOOR_ERROR, floor: EMPTY_FLOOR });
  });

  it("gives an error cell naming the floor and applies and starts nothing when token_env holds no token", async () => {
    const rig = await openClusterRig(scratches, cleanups);

    vi.stubEnv(FLOOR_TOKEN_ENV, undefined);
    const { cell } = await runCellToItsFrame(rig, "tok2");

    expect({ ...errorSummaryOf(cell), floor: await floorContentsOf(rig) }).toEqual({ ...FLOOR_ERROR, floor: EMPTY_FLOOR });
  });

  it("gives an error cell naming the floor, never a done one, when the floor url answers as no floor does", async () => {
    const floorRig = await startMemoryClusterFloor(cleanups);
    const rig = await openStudioAgainstFloor(scratches, floorRig, clusterCollectionFiles(), await serverAnsweringEmptyObjects(cleanups));
    const { cell } = await runCellToItsFrame(rig, "nf1");

    expect(errorSummaryOf(cell)).toEqual(FLOOR_ERROR);
  });
});

describe("a cluster cell the validate problems refuse", () => {
  it("refuses experiment.run_cell when the pack already has the generated line, and applies nothing to the floor", async () => {
    const rig = await openClusterRig(scratches, cleanups, clusterCollectionFiles(singleNodeLineFiles("experiment--alpha--work")));

    writeClusterExperiment(rig.dir, { arms: [{ model: "claude-haiku-5-5" }] });
    const reply = await runCellRequest(rig.client, "clash1", { experimentId: "alpha", task: "t-1", arm: "claude-haiku-5-5" });

    expect({ type: reply.type, reason: reply.reason, floor: await floorContentsOf(rig), cells: cellFilesOf(rig.dir, "alpha") }).toEqual({
      type: "refused",
      reason: expect.stringContaining("experiment--alpha--work is already in the pack"),
      floor: EMPTY_FLOOR,
      cells: [],
    });
  });

  it("refuses experiment.start when the pack already has an agent copy's id, and applies nothing to the floor", async () => {
    const rig = await openClusterRig(scratches, cleanups, clusterCollectionFiles(singleNodeLineFiles("spare-line", "worker--claude-haiku-5-5")));

    writeClusterExperiment(rig.dir, { arms: [{ model: "claude-haiku-5-5" }] });
    const reply = await sendRequest(rig.client, { id: "clash2", type: "experiment.start", experiment_id: "alpha", permission: "bypass" });

    expect({ type: reply.type, reason: reply.reason, floor: await floorContentsOf(rig), cells: cellFilesOf(rig.dir, "alpha") }).toEqual({
      type: "refused",
      reason: expect.stringContaining("worker--claude-haiku-5-5 is already in the pack"),
      floor: EMPTY_FLOOR,
      cells: [],
    });
  });
});

describe("a cluster cell whose file need climbs out of the experiment folder", () => {
  it("refuses experiment.run_cell and stores the outside file on the floor as no blob", async () => {
    const rig = await openClusterRig(scratches, cleanups);
    const { experiment } = writeClusterExperiment(rig.dir, { arms: [{ model: "claude-haiku-5-5" }] });
    const [task] = experiment.tasks as Array<{ needs: Record<string, unknown> }>;
    const { stores } = rig.floorRig;

    writeFileSync(join(rig.dir, "outside.md"), SECRET_TEXT);
    task.needs.ticket = { file: "../../outside.md" };
    writeFileSync(join(rig.dir, "experiments", "alpha", "experiment.json"), JSON.stringify(experiment, null, 2));
    const { hash } = await createMemoryStores().blobs().put(Buffer.from(SECRET_TEXT, "utf8"));
    const reply = await runCellRequest(rig.client, "climb1", { experimentId: "alpha", task: "t-1", arm: "claude-haiku-5-5" });

    expect({ type: reply.type, reason: reply.reason, secretOnFloor: await stores.blobs().get(hash), floor: await floorContentsOf(rig) }).toEqual({
      type: "refused",
      reason: expect.stringContaining("leaves the experiment folder"),
      secretOnFloor: null,
      floor: EMPTY_FLOOR,
    });
  });
});
