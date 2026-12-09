import { describe, expect, it } from "vitest";
import { transcriptEntries } from "./transcript-entries";

const out = (event: unknown) => ({ stream: "stdout" as const, text: JSON.stringify(event) });

const said = (text: string) => out({ type: "assistant", message: { content: [{ type: "text", text }] } });
const used = (name: string, input: Record<string, unknown>) => out({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
const toolAnswer = (fields: Record<string, unknown>) => out({ type: "user", message: { content: [{ type: "tool_result", ...fields }] } });
const refused = (content: string) => toolAnswer({ content, is_error: true });
const answered = (content: string) => toolAnswer({ content });

describe("transcriptEntries", () => {
  it("keeps what the agent said, as said", () => {
    expect(transcriptEntries([said("I read the packet.")])).toEqual([{ kind: "said", text: "I read the packet." }]);
  });

  it.each([
    { name: "Read", input: { file_path: "/tmp/run-1/tests.json" }, summary: "→ Read: /tmp/run-1/tests.json" },
    { name: "Bash", input: { command: "wc -c tests.json" }, summary: "→ Bash: wc -c tests.json" },
    { name: "Grep", input: { pattern: "hostKeys", path: "src" }, summary: "→ Grep: hostKeys" },
    { name: "TodoWrite", input: { todos: [] }, summary: "→ TodoWrite" },
  ])("shows the $name call with $input as the tool summary $summary", ({ name, input, summary }) => {
    expect(transcriptEntries([used(name, input)])).toEqual([{ kind: "tool", summary }]);
  });

  it("keeps the agent's thinking, Check the tide table first, as thinking", () => {
    const thought = out({ type: "assistant", message: { content: [{ type: "thinking", thinking: "Check the tide table first" }] } });

    expect(transcriptEntries([thought])).toEqual([{ kind: "thinking", text: "Check the tide table first" }]);
  });

  it.each([
    { label: "empty", thinking: "" },
    { label: "whitespace-only", thinking: " \n\t " },
  ])("yields no entry for a $label thinking block", ({ thinking }) => {
    const silent = out({ type: "assistant", message: { content: [{ type: "thinking", thinking, signature: "sig-1" }] } });

    expect(transcriptEntries([silent])).toEqual([]);
  });

  describe("with the agent's folder /home/me/runs/r1/v1 from the init event", () => {
    const init = out({ type: "system", subtype: "init", cwd: "/home/me/runs/r1/v1" });

    it.each([
      { name: "Write", input: { file_path: "/home/me/runs/r1/v1/prd-assessment.md" }, summary: "→ Write: prd-assessment.md" },
      { name: "Bash", input: { command: "cat /home/me/runs/r1/v1/prd.md && ls" }, summary: "→ Bash: cat prd.md && ls" },
      { name: "Read", input: { file_path: "/etc/hosts" }, summary: "→ Read: /etc/hosts" },
    ])("shows the $name call with $input as $summary", ({ name, input, summary }) => {
      expect(transcriptEntries([init, used(name, input)])).toEqual([{ kind: "tool", summary }]);
    });

    it("previews File created successfully at: prd-assessment.json for a Write answer naming the full path, keeping the result exact", () => {
      const call = out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Write", input: { file_path: "/home/me/runs/r1/v1/prd-assessment.json" } }] } });
      const result = "File created successfully at: /home/me/runs/r1/v1/prd-assessment.json";
      const answer = out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: result }] } });

      expect(transcriptEntries([init, call, answer])).toEqual([
        { kind: "tool", summary: "→ Write: prd-assessment.json", preview: "File created successfully at: prd-assessment.json", result },
      ]);
    });
  });

  it("shows the reason of a refusal with no matching call as an error, and leaves an unmatched ordinary answer out", () => {
    expect(transcriptEntries([refused("Claude requested permissions to read from /workspace/tests.json"), answered("12| const limit = 2;")])).toEqual([
      { kind: "error", text: "Claude requested permissions to read from /workspace/tests.json" },
    ]);
  });

  it("pairs the Read call on src/tides.ts with its answer into one tool entry", () => {
    const call = out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "src/tides.ts" } }] } });
    const answer = out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "12| const limit = 2;" }] } });

    expect(transcriptEntries([call, answer])).toEqual([{ kind: "tool", summary: "→ Read: src/tides.ts", result: "12| const limit = 2;" }]);
  });

  it("marks the Bash call on rm tides.db as an error when its answer, permission denied, is_error", () => {
    const call = out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "rm tides.db" } }] } });
    const answer = out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: "permission denied" }] } });

    expect(transcriptEntries([call, answer])).toEqual([{ kind: "tool", summary: "→ Bash: rm tides.db", result: "permission denied", isError: true }]);
  });

  it.each([
    { label: "a 150-character command and a 200-character result", command: "x".repeat(150), content: "y".repeat(200), summary: `→ Bash: ${"x".repeat(100)}…`, preview: `${"y".repeat(120)}…` },
    { label: "a multi-line result", command: "ls", content: "first line\nsecond line", summary: "→ Bash: ls", preview: "first line…" },
  ])("clips the summary and previews the first line of the result, keeping the full result, for $label", ({ command, content, summary, preview }) => {
    const call = out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command } }] } });
    const answer = out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content }] } });

    expect(transcriptEntries([call, answer])).toEqual([{ kind: "tool", summary, preview, result: content }]);
  });

  it("leaves the system and hook events out", () => {
    expect(transcriptEntries([out({ type: "system", subtype: "hook_started" }), out({ type: "system", subtype: "init" })])).toEqual([]);
  });

  it.each([
    { label: "3 turns in 5655 ms", event: { num_turns: 3, duration_ms: 5655, total_cost_usd: 0.1027117 }, text: "✓ finished — 5.7 s · $0.1027 · 3 turns" },
    { label: "1 turn in 8400 ms, singular", event: { result: "Done.", num_turns: 1, total_cost_usd: 0.0421, duration_ms: 8400 }, text: "✓ finished — 8.4 s · $0.0421 · 1 turn" },
    { label: "2 turns in 62000 ms, as minutes", event: { num_turns: 2, duration_ms: 62000, total_cost_usd: 0.5 }, text: "✓ finished — 1m 2s · $0.5000 · 2 turns" },
    { label: "is_error true", event: { is_error: true, num_turns: 3, duration_ms: 5655, total_cost_usd: 0.1027117 }, text: "✗ failed — 5.7 s · $0.1027 · 3 turns" },
    { label: "subtype error_max_turns", event: { subtype: "error_max_turns", num_turns: 3, duration_ms: 5655, total_cost_usd: 0.1027117 }, text: "✗ failed — 5.7 s · $0.1027 · 3 turns" },
  ])("sums the run up as $text for $label", ({ event, text }) => {
    expect(transcriptEntries([out({ type: "result", ...event })])).toEqual([{ kind: "result", text }]);
  });

  it("shows stderr and a line that is not JSON as they are", () => {
    expect(transcriptEntries([{ stream: "stderr", text: "auth expired" }, { stream: "stdout", text: "plain words" }])).toEqual([
      { kind: "error", text: "auth expired" },
      { kind: "raw", text: "plain words" },
    ]);
  });

  it("shows the agent's final words, which the result event repeats, as a pointer to the Answer", () => {
    const final = 'Here.\n{"status":"complete"}';

    expect(transcriptEntries([said("Reading."), said(final), out({ type: "result", result: final, num_turns: 2, duration_ms: 1000, total_cost_usd: 0.01 })])).toEqual([
      { kind: "said", text: "Reading." },
      { kind: "pointer", text: "Final answer, shown under Answer" },
      { kind: "result", text: "✓ finished — 1.0 s · $0.0100 · 2 turns" },
    ]);
  });

  it("keeps an earlier message with the same words as said, and points only the last copy of the final answer at the Answer", () => {
    expect(transcriptEntries([said("Done."), said("Done."), out({ type: "result", result: "Done.", num_turns: 2, duration_ms: 1000, total_cost_usd: 0.01 })])).toEqual([
      { kind: "said", text: "Done." },
      { kind: "pointer", text: "Final answer, shown under Answer" },
      { kind: "result", text: "✓ finished — 1.0 s · $0.0100 · 2 turns" },
    ]);
  });

  it("keeps the last message as said when the result event answers other words", () => {
    expect(transcriptEntries([said("Final words."), out({ type: "result", result: "Other.", num_turns: 1, duration_ms: 1000, total_cost_usd: 0.01 })])).toEqual([
      { kind: "said", text: "Final words." },
      { kind: "result", text: "✓ finished — 1.0 s · $0.0100 · 1 turn" },
    ]);
  });

  it("replaces nothing when the last message, More., is not the final answer Done.", () => {
    expect(transcriptEntries([said("Done."), said("More."), out({ type: "result", result: "Done.", num_turns: 2, duration_ms: 1000, total_cost_usd: 0.01 })])).toEqual([
      { kind: "said", text: "Done." },
      { kind: "said", text: "More." },
      { kind: "result", text: "✓ finished — 1.0 s · $0.0100 · 2 turns" },
    ]);
  });
});

