import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { injectJson, authHeaders, setupTestServer } from "../test-server.js";
import { JUDGE_LINE, judgeStation } from "./sink-fixtures.js";

const START = new Date("2026-01-01T00:00:00Z");
const MS_PER_MINUTE = 60_000;
let clock = START;

const floor = setupTestServer({}, () => clock);
const { deps } = floor;

const WITH_FALLBACK = { settings: { model: "claude-sonnet-5", modelFallback: "gemini-3.1-flash-lite", prompt: "Judge it.", image: "img:1", timeoutMinutes: 20 } };
const FIRST_POD = "agent-job-judge-x7k2p";
const FALLBACK_POD = "agent-job-judge-fallback-m4q9d";

const agentFailed = (exitCode: number) => ({ kind: "lifecycle", phase: "agent", status: "failed", exitCode });
const SECOND_RUN_SUCCEEDED = [
  { type: "result", result: "REVIEW_RESULT:SUCCESS" },
  { kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 },
];

beforeEach(() => {
  clock = START;
});

afterEach(() => {
  vi.restoreAllMocks();
});

function minutesAfterStart(minutes: number): Date {
  return new Date(START.getTime() + minutes * MS_PER_MINUTE);
}

async function dispatched() {
  const { definitions, runs } = deps();

  await Promise.all([definitions.put("line", "judge", JUDGE_LINE), definitions.put("station", "judge", judgeStation("judge-agent")), definitions.put("agent_definition", "judge-agent", WITH_FALLBACK)]);
  const { run } = await runs.start({ lineId: "judge", repo: "r", startItems: {} });

  await floor.loop().pass();
  const [visit] = await runs.visits(run.id);

  return visit!.id;
}

async function posted(visitId: string, pod: string | undefined, event: object) {
  const source = { agent: "judge-agent", station: "judge", task: visitId, pod, namespace: "agents" };

  return injectJson(floor.server(), { method: "POST", url: `/station-runs/${visitId}/sink`, headers: authHeaders(), payload: { source, event } });
}

async function reportOf(visitId: string) {
  await floor.loop().pass();

  return (await deps().runs.visit(visitId))?.report;
}

async function firstEndPostedTwice() {
  const visitId = await dispatched();

  clock = minutesAfterStart(5);
  await posted(visitId, FIRST_POD, agentFailed(1));
  clock = minutesAfterStart(10);
  const repeat = await posted(visitId, FIRST_POD, agentFailed(1));

  return { visitId, repeat };
}

describe("POST /station-runs/:id/sink, after a fallback was recorded for a pod's end", () => {
  it("answers 204 with no report, the 00:25 deadline and 1 fallback record when the same pod posts exit 1 again at 00:10", async () => {
    const { visitId, repeat } = await firstEndPostedTwice();
    const report = await reportOf(visitId);
    const visit = await deps().runs.visit(visitId);
    const fallbacks = await deps().records.list(visitId, "fallback", { limit: 10 });

    expect({ statusCode: repeat.statusCode, report, deadline: visit?.deadline, fallbacks: fallbacks.items.length }).toEqual({ statusCode: 204, report: null, deadline: minutesAfterStart(25), fallbacks: 1 });
  });

  it("reports success when the fallback pod succeeds after the first pod posted exit 1 twice", async () => {
    const { visitId } = await firstEndPostedTwice();

    for (const event of SECOND_RUN_SUCCEEDED) await posted(visitId, FALLBACK_POD, event);

    expect(await reportOf(visitId)).toMatchObject({ outcome: "success" });
  });

  it("reports failed with exit code 2 when the fallback pod exits 2 after the first pod posted exit 1 twice", async () => {
    const { visitId } = await firstEndPostedTwice();

    await posted(visitId, FALLBACK_POD, agentFailed(2));

    expect(await reportOf(visitId)).toEqual({ outcome: "failed", error: "agent failed: exit code 2" });
  });

  it("reports failed with exit code 2 when an end naming no pod follows the first pod's exit 1", async () => {
    const visitId = await dispatched();

    await posted(visitId, FIRST_POD, agentFailed(1));
    await posted(visitId, undefined, agentFailed(2));

    expect(await reportOf(visitId)).toEqual({ outcome: "failed", error: "agent failed: exit code 2" });
  });

  it("moves the deadline to 00:30 with no report when the same pod posts exit 1 again at 00:10 after the 00:05 deadline move failed with a 500", async () => {
    const visitId = await dispatched();

    vi.spyOn(deps().runs, "extendDeadline").mockRejectedValueOnce(new Error("connection lost"));
    clock = minutesAfterStart(5);
    const first = await posted(visitId, FIRST_POD, agentFailed(1));

    clock = minutesAfterStart(10);
    const again = await posted(visitId, FIRST_POD, agentFailed(1));
    const report = await reportOf(visitId);
    const visit = await deps().runs.visit(visitId);

    expect({ first: first.statusCode, again: again.statusCode, report, deadline: visit?.deadline }).toEqual({ first: 500, again: 204, report: null, deadline: minutesAfterStart(30) });
  });

  it("keeps the pod in the fallback record of an end that named one, and no pod key for an end that named none", async () => {
    const named = await dispatched();
    const unnamed = await dispatched();

    await posted(named, FIRST_POD, agentFailed(1));
    await posted(unnamed, undefined, agentFailed(1));
    const records = await Promise.all([named, unnamed].map((visitId) => deps().records.latest(visitId, "fallback")));
    const kept = { model: "claude-sonnet-5", fallback: "gemini-3.1-flash-lite", exitCode: 1 };

    expect(records.map((record) => record?.body)).toStrictEqual([{ ...kept, pod: FIRST_POD }, kept]);
  });
});
