import { describe, expect, it } from "vitest";
import { cellResultOf } from "./cell-result.js";

const cell = { task: "t-1", arm: "m", replicate: 1, permission: "acceptEdits" as const, fingerprint: { station_version: "v", prompt_sha256: "p", model: "m", cli_version: "1", start_sha: "s" } };
const base = { cell, outcomes: ["success"], wallMs: 5, startedAt: "now" };
const stdout = (text: string) => ({ stream: "stdout" as const, text });
const stated = (extra: Record<string, unknown>) => stdout(JSON.stringify({ type: "result", result: "LORE_NODE_RESULT: success", ...extra }));
const done = { exitCode: 0, outcome: "success" };

describe("cellResultOf", () => {
  it("is done with the stated outcome and the cost, turns and tokens the agent gave", () => {
    const lines = [stated({ total_cost_usd: 0.5, num_turns: 3, usage: { input_tokens: 1, output_tokens: 2 } })];

    expect(cellResultOf({ ...base, ending: done, lines })).toMatchObject({ state: "done", outcome: "success", cost_usd: 0.5, turns: 3, tokens: { input: 1, output: 2 } });
  });

  it("leaves out the cost when the agent gave none", () => {
    expect(cellResultOf({ ...base, ending: done, lines: [stated({})] })).not.toHaveProperty("cost_usd");
  });

  it.each([
    ["the result text", { exitCode: 0 }, [stdout(JSON.stringify({ type: "result", is_error: true, result: "rate limit" }))], "rate limit"],
    ["the last stderr line", { exitCode: 1 }, [{ stream: "stderr" as const, text: "Please run /login" }], "Please run /login"],
    ["the exit code", { exitCode: 3 }, [], "exit code 3"],
    ["cancelled", { exitCode: null }, [], "cancelled"],
  ])("is an error whose reason is %s", (source, ending, lines, reason) => {
    expect(cellResultOf({ ...base, ending, lines })).toMatchObject({ state: "error", reason });
  });

  it.each([
    {
      vendor: "claude",
      events: [{ type: "result", result: "LORE_NODE_RESULT: success", usage: { input_tokens: 10, cache_read_input_tokens: 200, cache_creation_input_tokens: 30, output_tokens: 5 } }],
      tokens: { input: 240, output: 5 },
    },
    {
      vendor: "codex",
      events: [
        { type: "item.completed", item: { type: "agent_message", text: "LORE_NODE_RESULT: success" } },
        { type: "turn.completed", usage: { input_tokens: 45407, cached_input_tokens: 29696, output_tokens: 64 } },
      ],
      tokens: { input: 45407, output: 64 },
    },
    {
      vendor: "gemini",
      events: [
        { type: "message", role: "assistant", content: "LORE_NODE_RESULT: success", delta: true },
        { type: "result", status: "success", stats: { input_tokens: 9, input: 7, cached: 2, output_tokens: 1 } },
      ],
      tokens: { input: 9, output: 1 },
    },
  ])("is done with the outcome, counts the cached input and leaves out the unstated cost for a $vendor transcript", ({ events, tokens }) => {
    const { state, outcome, tokens: counted, ...rest } = cellResultOf({ ...base, ending: done, lines: events.map((event) => stdout(JSON.stringify(event))) });

    expect({ state, outcome, counted, costed: "cost_usd" in rest }).toEqual({ state: "done", outcome: "success", counted: tokens, costed: false });
  });

  it("is an error with the start failure as reason when the agent could not start", () => {
    const ending = { exitCode: null, error: "could not start claude: spawn claude ENOENT" };

    expect(cellResultOf({ ...base, ending, lines: [] })).toMatchObject({ state: "error", reason: "could not start claude: spawn claude ENOENT" });
  });
});

describe("cellResultOf pricing a cell from the agent file's prices", () => {
  const codexTokens = [
    { type: "item.completed", item: { type: "agent_message", text: "LORE_NODE_RESULT: success" } },
    { type: "turn.completed", usage: { input_tokens: 45382, output_tokens: 251 } },
  ].map((event) => stdout(JSON.stringify(event)));
  const price = { inputPerMillion: 2, outputPerMillion: 8 };

  const priced = (extra: Partial<Parameters<typeof cellResultOf>[0]>) => {
    const { cost_usd: costUsd, cost_source: costSource } = cellResultOf({ ...base, ending: done, lines: codexTokens, ...extra });

    return { costUsd, costSource };
  };

  it("prices 45382 input and 251 output tokens at 2 and 8 per million as 0.092772 from the prices", () => {
    expect(priced({ price })).toEqual({ costUsd: 0.092772, costSource: "prices" });
  });

  it("leaves the cost out when the model has no price", () => {
    expect(priced({})).toEqual({ costUsd: undefined, costSource: undefined });
  });

  it("keeps the 0.13 the CLI reported over the price, with no source", () => {
    const lines = [stated({ total_cost_usd: 0.13, usage: { input_tokens: 45382, output_tokens: 251 } })];

    expect(priced({ price, lines })).toEqual({ costUsd: 0.13, costSource: undefined });
  });

  it("prices 1000 fresh input and 1000000 cache-read tokens at 2 and 0.5 per million as 0.502, as the floor does", () => {
    const lines = [stated({ usage: { input_tokens: 1000, cache_read_input_tokens: 1_000_000, output_tokens: 0 } })];

    expect(priced({ price: { ...price, cacheReadPerMillion: 0.5 }, lines })).toEqual({ costUsd: 0.502, costSource: "prices" });
  });

  it("prices 1000000 cache-write tokens at 3 per million as 3, as the floor does", () => {
    const lines = [stated({ usage: { input_tokens: 0, cache_creation_input_tokens: 1_000_000, output_tokens: 0 } })];

    expect(priced({ price: { ...price, cacheWritePerMillion: 3 }, lines })).toEqual({ costUsd: 3, costSource: "prices" });
  });

  it("leaves the cost out when no tokens were counted", () => {
    expect(priced({ price, lines: [stated({})] })).toEqual({ costUsd: undefined, costSource: undefined });
  });
});

