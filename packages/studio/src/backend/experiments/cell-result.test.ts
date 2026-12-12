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
});
