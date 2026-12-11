import { describe, expect, it } from "vitest";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";
import { JUDGE_LINE, judgeStation, visitAfterSink } from "./sink-fixtures.js";

const floor = setupTestServer();
const { deps } = floor;

const JUDGE = judgeStation("judge-agent");

const FIXED_NOW = new Date("2026-01-01T00:00:00Z");
const TIMEOUT_MINUTES = 20;
const WITH_FALLBACK = { settings: { model: "claude-sonnet-5", modelFallback: "gemini-3.1-flash-lite", prompt: "Judge it.", image: "img:1", timeoutMinutes: TIMEOUT_MINUTES } };
const WITHOUT_FALLBACK = { settings: { model: "claude-sonnet-5", prompt: "Judge it.", image: "img:1", timeoutMinutes: TIMEOUT_MINUTES } };

const agentFailed = (exitCode: number) => ({ kind: "lifecycle", phase: "agent", status: "failed", exitCode });
const SECOND_RUN_SUCCEEDED = [
  { kind: "lifecycle", phase: "init", status: "started" },
  { type: "init", model: "gemini-3.1-flash-lite" },
  { type: "message", role: "assistant", content: "REVIEW_RESULT:SUCCESS", delta: true },
  { type: "result", status: "success", stats: { input: 10, cached: 0, output_tokens: 5, duration_ms: 100, models: {} } },
  { kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 },
];

async function judgedAfter(agent: object, events: object[]) {
  const { visit, visitId } = await visitAfterSink(floor, { line: { id: "judge", body: JUDGE_LINE }, station: JUDGE, agentName: "judge-agent", agent, events });

  return { judged: visit, visitId };
}

describe("POST /station-runs/:id/sink, from a visit whose agent names a model fallback", () => {
  it("waits for the gemini-3.1-flash-lite run after claude-sonnet-5 exits 1", async () => {
    const { judged } = await judgedAfter(WITH_FALLBACK, [agentFailed(1)]);

    expect(judged?.report).toBeNull();
  });

  it("reports success when the gemini-3.1-flash-lite run succeeds after claude-sonnet-5 exits 1", async () => {
    const { judged } = await judgedAfter(WITH_FALLBACK, [agentFailed(1), ...SECOND_RUN_SUCCEEDED]);

    expect(judged?.report).toMatchObject({ outcome: "success" });
  });

  it("reports failed with exit code 2 when the fallback run exits 2 too, waiting for no third run", async () => {
    const { judged } = await judgedAfter(WITH_FALLBACK, [agentFailed(1), { kind: "lifecycle", phase: "init", status: "started" }, agentFailed(2)]);

    expect(judged?.report).toEqual({ outcome: "failed", error: "agent failed: exit code 2" });
  });

  it("reports failed at once when claude-sonnet-5 exits 124, the deadline", async () => {
    const { judged } = await judgedAfter(WITH_FALLBACK, [agentFailed(124)]);

    expect(judged?.report).toMatchObject({ outcome: "failed" });
  });

  it("reports failed at once when claude-sonnet-5 exits 137, killed", async () => {
    const { judged } = await judgedAfter(WITH_FALLBACK, [agentFailed(137)]);

    expect(judged?.report).toMatchObject({ outcome: "failed" });
  });

  it("reports failed at once when the init phase fails on the apt tool", async () => {
    const { judged } = await judgedAfter(WITH_FALLBACK, [{ kind: "lifecycle", phase: "init", status: "failed", tool: "apt" }]);

    expect(judged?.report).toMatchObject({ outcome: "failed" });
  });

  it("keeps a fallback record of claude-sonnet-5 to gemini-3.1-flash-lite at exit 1 while waiting", async () => {
    const { visitId } = await judgedAfter(WITH_FALLBACK, [agentFailed(1)]);
    const record = await deps().records.latest(visitId, "fallback");

    expect(record?.body).toEqual({ model: "claude-sonnet-5", fallback: "gemini-3.1-flash-lite", exitCode: 1 });
  });

  it("serves the fallback record of claude-sonnet-5 to gemini-3.1-flash-lite at GET records?kind=fallback", async () => {
    const { visitId } = await judgedAfter(WITH_FALLBACK, [agentFailed(1)]);
    const { result } = await injectJson<{ items: { body: unknown }[] }>(floor.server(), { method: "GET", url: `/station-runs/${visitId}/records?kind=fallback`, headers: authHeaders() });

    expect(result.items.map((record) => record.body)).toEqual([{ model: "claude-sonnet-5", fallback: "gemini-3.1-flash-lite", exitCode: 1 }]);
  });

  it("prices the gpt-5.5-codex run's 1,000,000 tokens in at its $2 when the result names no model, not at claude-sonnet-5's $3", async () => {
    const prices = { "claude-sonnet-5": { inputPerMillion: 3, outputPerMillion: 15 }, "gpt-5.5-codex": { inputPerMillion: 2, outputPerMillion: 8 } };
    const agent = { settings: { ...WITH_FALLBACK.settings, modelFallback: "gpt-5.5-codex", prices } };
    const codexResult = { type: "turn.completed", usage: { input_tokens: 1_000_000, cached_input_tokens: 0, output_tokens: 0 } };
    const { visitId } = await judgedAfter(agent, [agentFailed(1), { kind: "lifecycle", phase: "init", status: "started" }, codexResult]);
    const call = await deps().records.latest(visitId, "llm_call");

    expect(call?.body).toMatchObject({ costUsd: 2, models: { "gpt-5.5-codex": { cost_usd: 2 } } });
  });

  it("moves the deadline to 20 minutes after the failed first run's event", async () => {
    const { judged } = await judgedAfter(WITH_FALLBACK, [agentFailed(1)]);

    expect(judged?.deadline).toEqual(new Date(FIXED_NOW.getTime() + TIMEOUT_MINUTES * 60_000));
  });
});

describe("POST /station-runs/:id/sink, from a visit whose agent names no model fallback", () => {
  it("reports failed at once when claude-sonnet-5 exits 1", async () => {
    const { judged } = await judgedAfter(WITHOUT_FALLBACK, [agentFailed(1)]);

    expect(judged?.report).toEqual({ outcome: "failed", error: "agent failed: exit code 1" });
  });
});
