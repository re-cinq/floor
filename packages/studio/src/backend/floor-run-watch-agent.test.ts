import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { TestRunState } from "../test-run/test-run-state.js";
import { WORKER_COLLECTION } from "./collection-view.fixtures.js";
import { useAgentsRig } from "./embedded-agents.fixtures.js";
import { SERVICE_TOKEN } from "./embedded-floor.fixtures.js";
import { startFloorRun } from "./floor-run-start.js";
import { watchFloorRun } from "./floor-run-watch.js";
import { readTestLine } from "./read-test-line.js";
import { collectionOnDisk } from "./studio.fixtures.js";

const AGENT_CLAIM_TIMEOUT_MS = 20_000;

describe("watchFloorRun on the keyed agent line flow answered by the embedded agents", () => {
  const rig = useAgentsRig();
  const stops: Array<() => void> = [];

  afterEach(() => stops.splice(0).forEach((stop) => stop()));

  async function settledRunOf(...claudeArgs: Parameters<typeof rig.installFakeClaude>) {
    rig.installFakeClaude(...claudeArgs);
    const collectionDir = collectionOnDisk(WORKER_COLLECTION);
    const folder = mkdtempSync(join(tmpdir(), "run-folder-"));
    const picks = new Map<string, ReturnType<typeof rig.picksWith>>();
    rig.start({ timings: undefined, picksOfRun: (runId) => picks.get(runId) });
    const { run } = await startFloorRun({ url: rig.floor.url, token: SERVICE_TOKEN }, { collectionDir, lineId: "flow", entered: { ticket: "T-1" }, hostKeys: [] });
    picks.set(run.id, rig.picksWith(folder));
    const states: TestRunState[] = [];
    const problems: string[] = [];

    const { stop } = watchFloorRun({ url: rig.floor.url, token: SERVICE_TOKEN }, { runId: run.id, line: await readTestLine(collectionDir, "flow"), folder }, { onState: (state) => states.push(state), onProblem: (message) => problems.push(message) });
    stops.push(stop);
    await rig.waitFor("a settled state", () => states.some(({ status }) => status === "settled"));

    return { settled: states.find(({ status }) => status === "settled"), problems };
  }

  it("gives a settled finished state with the work visit reported success and no problem when the fake claude prints success", async () => {
    const { settled, problems } = await settledRunOf(100);

    expect({ status: settled?.status, ending: settled?.ending, visits: settled?.visits.map(({ nodeId, kind, report }) => ({ nodeId, kind, report })), problems }).toEqual({
      status: "settled",
      ending: { outcome: "finished" },
      visits: [{ nodeId: "work", kind: "agent", report: { outcome: "success", produced: {} } }],
      problems: [],
    });
  }, AGENT_CLAIM_TIMEOUT_MS);

  it("shows the work visit costUsd 0.0421 and agentDurationMs 8400 when the fake claude's result line states them", async () => {
    const { settled } = await settledRunOf(100, { totalCostUsd: 0.0421, durationMs: 8400 });

    expect(settled?.visits).toMatchObject([{ nodeId: "work", costUsd: 0.0421, agentDurationMs: 8400 }]);
  }, AGENT_CLAIM_TIMEOUT_MS);
});
