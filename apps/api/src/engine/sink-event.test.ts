import { describe, expect, it } from "vitest";
import { peel, readSinkEvent, spokenIn } from "./sink-event.js";

const SOURCE = { agent: "floor-1", pod: "p", namespace: "n" };
const SHA = "a".repeat(64);

function enveloped(event: unknown): unknown {
  return { source: SOURCE, event };
}

describe("peel", () => {
  it("takes the payload out of the subsystem's envelope", () => {
    expect(peel(enveloped({ type: "assistant" }))).toEqual({ type: "assistant" });
  });

  it("leaves a bare payload as it came", () => {
    expect(peel({ type: "assistant" })).toEqual({ type: "assistant" });
  });
});

describe("readSinkEvent", () => {
  it("reads a Claude stream line as a turn", () => {
    expect(readSinkEvent(enveloped({ type: "assistant", message: {} }))).toEqual({ kind: "turn" });
  });

  it("reads the result line with its text and cost", () => {
    const line = { type: "result", result: "LORE_NODE_RESULT: success", is_error: false, total_cost_usd: 0.42, num_turns: 7, duration_ms: 9000 };

    expect(readSinkEvent(enveloped(line))).toEqual({
      kind: "result",
      text: "LORE_NODE_RESULT: success",
      failed: false,
      cost: { costUsd: 0.42, turns: 7, durationMs: 9000, usage: undefined, models: undefined },
    });
  });

  it("keeps what each of Claude's models read, wrote and cost: the one it was given, and the one it called on the side", () => {
    const modelUsage = {
      "claude-sonnet-4-6": { inputTokens: 900, outputTokens: 400, cacheReadInputTokens: 5000, cacheCreationInputTokens: 300, costUSD: 0.4, contextWindow: 200000 },
      "claude-haiku-4-5": { inputTokens: 120, outputTokens: 30, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: 0.02 },
    };
    const read = readSinkEvent(enveloped({ type: "result", result: "done", total_cost_usd: 0.42, modelUsage }));

    expect(read).toMatchObject({
      cost: {
        models: {
          "claude-sonnet-4-6": { input_tokens: 900, cache_read_input_tokens: 5000, cache_creation_input_tokens: 300, output_tokens: 400, cost_usd: 0.4 },
          "claude-haiku-4-5": { input_tokens: 120, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 30, cost_usd: 0.02 },
        },
      },
    });
  });

  it("reads Gemini's last line: no words, its counts under the names costs are read by", () => {
    const line = { type: "result", timestamp: "2026-09-29T10:43:29.000Z", status: "success", stats: { total_tokens: 1200, input_tokens: 1000, output_tokens: 200, cached: 300, input: 700, duration_ms: 9000, tool_calls: 2, models: {} } };

    expect(readSinkEvent(enveloped(line))).toEqual({
      kind: "result",
      text: "",
      failed: false,
      cost: { costUsd: undefined, turns: undefined, durationMs: 9000, usage: { input_tokens: 700, cache_read_input_tokens: 300, output_tokens: 200 }, models: undefined },
    });
  });

  it("keeps what each of Gemini's models read and wrote: the one it was given, and the one it called on the side", () => {
    const models = {
      "gemini-3.1-pro-preview": { total_tokens: 1100, input_tokens: 900, output_tokens: 200, cached: 300, input: 600 },
      "gemini-3-flash-preview": { total_tokens: 110, input_tokens: 100, output_tokens: 10, cached: 0, input: 100 },
    };
    const read = readSinkEvent(enveloped({ type: "result", status: "success", stats: { input: 700, cached: 300, output_tokens: 210, duration_ms: 9000, models } }));

    expect(read).toMatchObject({
      cost: {
        models: {
          "gemini-3.1-pro-preview": { input_tokens: 600, cache_read_input_tokens: 300, output_tokens: 200 },
          "gemini-3-flash-preview": { input_tokens: 100, cache_read_input_tokens: 0, output_tokens: 10 },
        },
      },
    });
  });

  it("reads Gemini's last line when it failed, with the reason it gave", () => {
    const line = { type: "result", status: "error", error: { type: "FatalToolExecutionError", message: "the tool could not run" }, stats: {} };

    expect(readSinkEvent(enveloped(line))).toMatchObject({ kind: "result", text: "the tool could not run", failed: true });
  });

  it("reads Codex's turn.completed as its last line: no words, its 7742 read with 6400 cached as 1342 input and 6400 read from the cache", () => {
    const line = { type: "turn.completed", usage: { input_tokens: 7742, cached_input_tokens: 6400, output_tokens: 5, reasoning_output_tokens: 0 } };

    expect(readSinkEvent(enveloped(line))).toEqual({
      kind: "result",
      text: "",
      failed: false,
      cost: { usage: { input_tokens: 1342, cache_read_input_tokens: 6400, output_tokens: 5 } },
    });
  });

  it("reads Codex's turn.failed as a failed last line, with the reason it gave", () => {
    const line = { type: "turn.failed", error: { message: "unexpected status 401 Unauthorized" } };

    expect(readSinkEvent(enveloped(line))).toEqual({ kind: "result", text: "unexpected status 401 Unauthorized", failed: true, cost: {} });
  });

  it("reads Codex's error line as a turn, since Codex retries after it", () => {
    expect(readSinkEvent(enveloped({ type: "error", message: "Reconnecting... 2/5" }))).toEqual({ kind: "turn" });
  });

  it("reads an uploaded file as produced under the name after produced.", () => {
    const file = { kind: "file", event: "produced.review_findings", path: "/w/findings.md", uploaded: true, bytes: 10, sha256: SHA };

    expect(readSinkEvent(enveloped(file))).toEqual({ kind: "file", name: "review_findings", ref: `sha256-${SHA}` });
  });

  it("reads a file that was not uploaded as produced with nothing stored", () => {
    const file = { kind: "file", event: "produced.review_findings", path: "/w/findings.md", reason: "missing" };

    expect(readSinkEvent(enveloped(file))).toEqual({ kind: "file", name: "review_findings", ref: null });
  });

  it("forged hash: a sha256 that is not 64 hex characters is not a file event", () => {
    const file = { kind: "file", event: "produced.x", uploaded: true, sha256: "../../etc/passwd" };

    expect(readSinkEvent(enveloped(file))).toEqual({ kind: "log" });
  });

  it("reads the agent phase succeeding as the visit's end", () => {
    expect(readSinkEvent(enveloped({ kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 }))).toEqual({ kind: "ended", failed: false });
  });

  it("reads the agent phase failing, with its exit code", () => {
    const ended = readSinkEvent(enveloped({ kind: "lifecycle", phase: "agent", status: "failed", exitCode: 1 }));

    expect(ended).toEqual({ kind: "ended", failed: true, error: "agent failed: exit code 1", phase: "agent", exitCode: 1 });
  });

  it("reads exit code 124 as a timeout", () => {
    const ended = readSinkEvent(enveloped({ kind: "lifecycle", phase: "agent", status: "failed", exitCode: 124 }));

    expect(ended).toEqual({ kind: "ended", failed: true, error: "timeout: the agent ran past its deadline", phase: "agent", exitCode: 124 });
  });

  it("reads the init phase failing as the visit's end, naming the tool", () => {
    const ended = readSinkEvent(enveloped({ kind: "lifecycle", phase: "init", status: "failed", tool: "files", exitCode: 1 }));

    expect(ended).toEqual({ kind: "ended", failed: true, error: "init failed: tool files, exit code 1", phase: "init", exitCode: 1 });
  });

  it("reads the init phase finishing as a log line, the agent being still to run", () => {
    expect(readSinkEvent(enveloped({ kind: "lifecycle", phase: "init", status: "succeeded" }))).toEqual({ kind: "log" });
  });

  it("reads a line that was not JSON as a log line", () => {
    expect(readSinkEvent(enveloped("plain text from the pod"))).toEqual({ kind: "log" });
  });
});

describe("spokenIn", () => {
  const SAID = [
    { type: "init", model: "gemini-3.1-pro-preview" },
    { type: "message", role: "user", content: "Review it." },
    { type: "message", role: "assistant", content: "Looks good.\n", delta: true },
    { type: "tool_use", tool_name: "write_file", parameters: { content: "REVIEW_RESULT:CHANGES_REQUESTED" } },
    { type: "message", role: "assistant", content: "REVIEW_RESULT:APPROVED", delta: true },
  ];

  it("puts together what the agent said, from the pieces it said it in", () => {
    expect(spokenIn(SAID)).toBe("Looks good.\nREVIEW_RESULT:APPROVED");
  });

  it("is the last message Codex completed, its reasoning and commands left out", () => {
    const codex = [
      { type: "thread.started", thread_id: "01a13b9c" },
      { type: "item.completed", item: { id: "item_0", type: "agent_message", text: "Reading the diff." } },
      { type: "item.completed", item: { id: "item_1", type: "reasoning", text: "REVIEW_RESULT:CHANGES_REQUESTED" } },
      { type: "item.completed", item: { id: "item_2", type: "command_execution", command: "git diff", aggregated_output: "", exit_code: 0 } },
      { type: "item.completed", item: { id: "item_3", type: "agent_message", text: "REVIEW_RESULT:APPROVED" } },
      { type: "turn.completed", usage: { input_tokens: 10, cached_input_tokens: 0, output_tokens: 2 } },
    ];

    expect(spokenIn(codex)).toBe("REVIEW_RESULT:APPROVED");
  });

  it("is empty for an agent that said nothing", () => {
    expect(spokenIn([{ type: "init" }, { type: "message", role: "user", content: "Review it." }])).toBe("");
  });
});
