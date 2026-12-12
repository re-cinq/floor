import { describe, expect, it } from "vitest";
import { cellResultOf } from "./cell-result.js";

const cell = { task: "t-1", arm: "m", replicate: 1, permission: "acceptEdits" as const, fingerprint: { station_version: "v", prompt_sha256: "p", model: "m", cli_version: "1", start_sha: "s" } };
const base = { cell, outcomes: ["success"], wallMs: 5, startedAt: "now" };
const stdout = (text: string) => ({ stream: "stdout" as const, text });

describe("cellResultOf", () => {
  it("is done with the stated outcome and states cost, turns and tokens only when given", () => {
    const text = JSON.stringify({ type: "result", result: "LORE_NODE_RESULT: success", total_cost_usd: 0.5, num_turns: 3, usage: { input_tokens: 1, output_tokens: 2 } });

    expect(cellResultOf({ ...base, ending: { exitCode: 0, outcome: "success" }, lines: [stdout(text)] })).toMatchObject({ state: "done", outcome: "success", cost_usd: 0.5, turns: 3, tokens: { input: 1, output: 2 } });
    expect(cellResultOf({ ...base, ending: { exitCode: 0, outcome: "success" }, lines: [stdout(JSON.stringify({ type: "result", result: "LORE_NODE_RESULT: success" }))] })).not.toHaveProperty("cost_usd");
  });

  it("is an error whose reason is the result text, else the last stderr line, else the exit code, or cancelled", () => {
    const rate = JSON.stringify({ type: "result", is_error: true, result: "rate limit" });

    expect(cellResultOf({ ...base, ending: { exitCode: 0 }, lines: [stdout(rate)] })).toMatchObject({ state: "error", reason: "rate limit" });
    expect(cellResultOf({ ...base, ending: { exitCode: 1 }, lines: [{ stream: "stderr", text: "Please run /login" }] })).toMatchObject({ state: "error", reason: "Please run /login" });
    expect(cellResultOf({ ...base, ending: { exitCode: 3 }, lines: [] })).toMatchObject({ reason: "exit code 3" });
    expect(cellResultOf({ ...base, ending: { exitCode: null }, lines: [] })).toMatchObject({ reason: "cancelled" });
  });
});
