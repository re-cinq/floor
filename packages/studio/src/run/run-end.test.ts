import { describe, expect, it } from "vitest";
import type { RunLine } from "../protocol.js";
import { runEndOf } from "./run-end.js";

const stdoutLines = (...events: object[]): RunLine[] => events.map((event) => ({ stream: "stdout" as const, text: JSON.stringify(event) }));

describe("runEndOf", () => {
  it("answers the last agent_message and its counts for a codex transcript", () => {
    const lines = stdoutLines(
      { type: "thread.started", thread_id: "x" },
      { type: "turn.started" },
      { type: "item.completed", item: { id: "item_0", type: "agent_message", text: "hello" } },
      { type: "item.completed", item: { id: "item_2", type: "agent_message", text: "Done.\n\nLORE_NODE_RESULT: success" } },
      { type: "turn.completed", usage: { input_tokens: 45407, cached_input_tokens: 29696, output_tokens: 64 } },
    );

    expect(runEndOf(lines)).toMatchObject({
      answer: "Done.\n\nLORE_NODE_RESULT: success",
      failed: false,
      usage: { input_tokens: 15711, cache_read_input_tokens: 29696, output_tokens: 64 },
    });
  });

  it("answers the error message as an error result for a codex turn.failed", () => {
    const lines = stdoutLines({ type: "thread.started", thread_id: "x" }, { type: "turn.failed", error: { message: "model not supported" } });

    expect(runEndOf(lines)).toMatchObject({ answer: "model not supported", failed: true });
  });

  it("joins the assistant messages and answers the stats for a gemini transcript", () => {
    const lines = stdoutLines(
      { type: "message", role: "assistant", content: "All ok.\n", delta: true },
      { type: "message", role: "assistant", content: "LORE_NODE_RESULT: success", delta: true },
      { type: "result", status: "success", stats: { input_tokens: 9, input: 7, cached: 2, output_tokens: 1, duration_ms: 20 } },
    );

    expect(runEndOf(lines)).toMatchObject({
      answer: "All ok.\nLORE_NODE_RESULT: success",
      failed: false,
      durationMs: 20,
      usage: { input_tokens: 7, cache_read_input_tokens: 2, output_tokens: 1 },
    });
  });
});
