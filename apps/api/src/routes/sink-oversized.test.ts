import { describe, expect, it } from "vitest";
import type { RecordKind, StationBody } from "@floor/store";
import { authHeaders, injectJson, setupTestServer } from "../test-server.js";
import { JUDGE_LINE, judgeStation, visitAfterSink } from "./sink-fixtures.js";

const floor = setupTestServer();
const { server, deps } = floor;

const AGENT = { settings: { model: "claude-sonnet-5-6", prompt: "Judge it.", image: "img:1", timeoutMinutes: 20 } };

const MARKER = '\nLORE_NODE_RESULT: {"outcome":"changes_requested"}';
const LONG_RESULT = "a".repeat(70_000 - MARKER.length) + MARKER;
const COUNTED = { failed: false, costUsd: 1.5, turns: 3 };
const TEXT_AT_THE_CAP = "a".repeat(65_536 - JSON.stringify({ text: "", ...COUNTED }).length);

const ENDED = { kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 };
const TURN_COMPLETED = { type: "turn.completed", usage: { input_tokens: 7742, cached_input_tokens: 6400, output_tokens: 5 } };

describe("POST /station-runs/:id/sink, with a body over the record cap", () => {
  it("reports changes_requested and costs $1.5 when a result of 70,000 characters ends in that marker", async () => {
    const { visitId } = await claudeJudged(LONG_RESULT);
    const { result } = await visitRead(visitId);

    expect(result).toMatchObject({ report: { outcome: "changes_requested" }, cost: { costUsd: 1.5 } });
  });

  it("answers a cost of $1.5 over 3 turns, with no storedRef, for a result of 70,000 characters", async () => {
    const { visitId } = await claudeJudged(LONG_RESULT);
    const { result } = await visitRead(visitId);

    expect((result as { cost?: unknown }).cost).toEqual({ costUsd: 1.5, turns: 3 });
  });

  it("fills the station's output file with all 70,000 characters of the result", async () => {
    const { runId } = await claudeJudged(LONG_RESULT, [{ name: "judge_output", kind: "file", from: "output" }]);
    const bag = await deps().runs.bag(runId);
    const said = await deps().blobs.get(bag.judge_output.ref);

    expect(said!.bytes.toString()).toBe(LONG_RESULT);
  });

  it.each([
    { cut: "the first 8,192 characters", text: LONG_RESULT, kept: "a".repeat(8192) },
    { cut: "8,191 characters, leaving out the pair the cut would split,", text: `${"a".repeat(8191)}\u{1F600}${LONG_RESULT}`, kept: "a".repeat(8191) },
  ])("keeps $cut in the llm_call record and the whole body in the blob it names", async ({ text, kept }) => {
    const { visitId } = await claudeJudged(text);

    expect(await storedRecord(visitId, "llm_call")).toEqual({
      record: { text: kept, ...COUNTED, storedRef: expect.any(String) },
      blob: { text, ...COUNTED },
    });
  });

  it("keeps a body of exactly 65,536 bytes in its record, with no storedRef", async () => {
    const { visitId } = await claudeJudged(TEXT_AT_THE_CAP);
    const { record } = await storedRecord(visitId, "llm_call");

    expect({ bytes: Buffer.byteLength(JSON.stringify(record)), record }).toEqual({ bytes: 65_536, record: { text: TEXT_AT_THE_CAP, ...COUNTED } });
  });

  it.each([
    { outcome: "keeps", what: "of 1,024 characters", subtype: "s".repeat(1024), kept: { subtype: "s".repeat(1024) } },
    { outcome: "leaves out", what: "of 1,025 characters", subtype: "s".repeat(1025), kept: {} },
    { outcome: "leaves out", what: "of 70,000 characters", subtype: "s".repeat(70_000), kept: {} },
    { outcome: "leaves out", what: "that is an object holding 70,000 characters", subtype: { name: "s".repeat(70_000) }, kept: {} },
  ])("$outcome a subtype $what in the record of a turn over the cap", async ({ subtype, kept }) => {
    const turn = { type: "system", subtype, content: "c".repeat(70_000) };
    const { visitId } = await judged([turn, ENDED]);

    expect(await storedRecord(visitId, "turn")).toEqual({
      record: { type: "system", ...kept, storedRef: expect.any(String) },
      blob: turn,
    });
  });

  it("reports failed, as the posted Codex message says, when the line names a blob of its own as storedRef that says changes_requested", async () => {
    const foreign = await deps().blobs.put(Buffer.from(JSON.stringify(codexMessage(MARKER))), "application/json");
    const message = { ...codexMessage("LORE_NODE_RESULT: failed"), storedRef: foreign.hash };
    const { visit, visitId } = await judged([message, TURN_COMPLETED, ENDED]);
    const stored = await storedRecord(visitId, "turn");

    expect({ outcome: visit?.report?.outcome, ...stored }).toEqual({
      outcome: "failed",
      record: { type: "item.completed", spoken: true, storedRef: expect.any(String) },
      blob: message,
    });
  });

  it("reports changes_requested when a Codex message of 70,000 characters ends in that marker and turn.completed carries no text", async () => {
    const { visit } = await judged([codexMessage(LONG_RESULT), TURN_COMPLETED, ENDED]);

    expect(visit?.report).toMatchObject({ outcome: "changes_requested" });
  });

  it("keeps type, subtype and apiKeySource of a Claude init line over the cap in its turn record, and the whole line in the blob it names", async () => {
    const tools = Array.from(Array(5_000).keys(), (index) => `mcp__tool_${index}`);
    const init = { type: "system", subtype: "init", apiKeySource: "none", tools };
    const { visitId } = await judged([init, ENDED]);

    expect(await storedRecord(visitId, "turn")).toEqual({
      record: { type: "system", subtype: "init", apiKeySource: "none", storedRef: expect.any(String) },
      blob: init,
    });
  });

  it("fails the visit with the first 300 characters of the error when the agent phase failed for a reason of 70,000 characters", async () => {
    const reason = "r".repeat(70_000);
    const { visit } = await judged([{ kind: "lifecycle", phase: "agent", status: "failed", reason, exitCode: 1 }]);

    expect(visit?.report).toEqual({ outcome: "failed", error: `agent failed: ${reason}`.slice(0, 300) });
  });

  it("refuses the end with a 409 that names the missing blob, and reports nothing, when the blob of an llm_call record is gone", async () => {
    const gone = `sha256-${"0".repeat(64)}`;
    const { visitId } = await judged([]);
    await deps().records.append(visitId, [{ kind: "llm_call", body: { text: "", ...COUNTED, storedRef: gone }, occurredAt: new Date("2026-01-01T00:00:00Z") }]);

    const { statusCode, result } = await post(visitId, ENDED);
    await floor.loop().pass();
    const visit = await deps().runs.visit(visitId);

    expect({ statusCode, result, report: visit?.report }).toMatchObject({ statusCode: 409, result: { detail: `visit "${visitId}" has a record whose blob "${gone}" is gone` }, report: null });
  });

  it("reports the changes_requested a Codex message says when the blob of a command_execution turn over the cap is gone", async () => {
    const gone = `sha256-${"0".repeat(64)}`;
    const { visitId } = await judged([codexMessage(LONG_RESULT), TURN_COMPLETED]);
    await deps().records.append(visitId, [{ kind: "turn", body: { type: "item.completed", storedRef: gone }, occurredAt: new Date("2026-01-01T00:00:00Z") }]);

    const { statusCode } = await post(visitId, ENDED);
    await floor.loop().pass();
    const visit = await deps().runs.visit(visitId);

    expect({ statusCode, outcome: visit?.report?.outcome }).toEqual({ statusCode: 204, outcome: "changes_requested" });
  });

  it.each([
    {
      what: "a usage of 900 iterations, with both its counts",
      counted: { usage: { input_tokens: 10, output_tokens: 5, iterations: Array.from({ length: 900 }, () => ({ type: "message", input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 })) } },
      kept: { usage: { input_tokens: 10, output_tokens: 5 } },
    },
    { what: "a model named in 70,000 characters", counted: { modelUsage: { ["m".repeat(70_000)]: { inputTokens: 10, costUSD: 1.5 } } }, kept: {} },
  ])("keeps the outcome and the cost of a result over the cap that counts $what", async ({ counted, kept }) => {
    const { visitId } = await judged([{ ...resultLine(MARKER), ...counted }, ENDED]);
    const { result } = await visitRead(visitId);
    const { report, cost } = result as { report?: { outcome: string }; cost?: unknown };

    expect({ outcome: report?.outcome, cost }).toEqual({ outcome: "changes_requested", cost: { costUsd: 1.5, turns: 3, ...kept } });
  });

  it("takes a result line of 2 MiB with a 204, keeps its cost of $1.5 and reports the changes_requested its marker names", async () => {
    const { visitId } = await judged([]);
    const { statusCode } = await post(visitId, resultLine("a".repeat(2 * 1024 * 1024) + MARKER));
    await post(visitId, ENDED);
    await floor.loop().pass();
    const { result } = await visitRead(visitId);

    expect({ statusCode, ...(result as object) }).toMatchObject({ statusCode: 204, report: { outcome: "changes_requested" }, cost: { costUsd: 1.5 } });
  });

  it("answers 413 to a post of 8 MiB and one byte, and leaves no record of it", async () => {
    const { visitId } = await judged([]);
    const { statusCode } = await post(visitId, resultLine("a"), { "content-length": String(8 * 1024 * 1024 + 1) });
    const record = await deps().records.latest(visitId, "llm_call");

    expect({ statusCode, record }).toEqual({ statusCode: 413, record: null });
  });
});

function claudeJudged(result: string, produces: StationBody["produces"] = []) {
  return judged([resultLine(result), ENDED], produces);
}

function resultLine(result: string) {
  return { type: "result", result, is_error: false, total_cost_usd: 1.5, num_turns: 3 };
}

function judged(events: object[], produces: StationBody["produces"] = []) {
  return visitAfterSink(floor, { line: { id: "judge", body: JUDGE_LINE }, station: judgeStation("judge-agent", produces), agentName: "judge-agent", agent: AGENT, events });
}

function codexMessage(text: string) {
  return { type: "item.completed", item: { id: "item_0", type: "agent_message", text } };
}

function post(visitId: string, event: object, headers: Record<string, string> = {}) {
  return injectJson(server(), { method: "POST", url: `/station-runs/${visitId}/sink`, headers: { ...authHeaders(), ...headers }, payload: { source: { agent: "a" }, event } });
}

function visitRead(visitId: string) {
  return injectJson(server(), { method: "GET", url: `/station-runs/${visitId}`, headers: authHeaders() });
}

async function storedRecord(visitId: string, kind: RecordKind) {
  const latest = await deps().records.latest(visitId, kind);
  const record = latest?.body as { storedRef?: string } | undefined;
  const blob = record?.storedRef ? await deps().blobs.get(record.storedRef) : null;

  return { record, blob: blob && (JSON.parse(blob.bytes.toString()) as unknown) };
}
