import { describe, expect, it } from "vitest";
import { transcriptEntries } from "./transcript-entries";
import { out } from "./transcript-fixtures";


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
    { name: "Read", input: { file_path: "/tmp/run-1/tests.json" }, summary: "→ Read: /tmp/run-1/tests.json", shown: '{\n  "file_path": "/tmp/run-1/tests.json"\n}' },
    { name: "Bash", input: { command: "wc -c tests.json" }, summary: "→ Bash: wc -c tests.json", shown: "wc -c tests.json" },
    { name: "Grep", input: { pattern: "hostKeys", path: "src" }, summary: "→ Grep: hostKeys", shown: '{\n  "pattern": "hostKeys",\n  "path": "src"\n}' },
    { name: "TodoWrite", input: { todos: [] }, summary: "→ TodoWrite", shown: '{\n  "todos": []\n}' },
  ])("shows the $name call with $input as the tool summary $summary and the input $shown", ({ name, input, summary, shown }) => {
    expect(transcriptEntries([used(name, input)])).toEqual([{ kind: "tool", summary, input: shown }]);
  });

  it("keeps the old and new text of an Edit call on /w/tides.ts as the entry's input", () => {
    const edit = used("Edit", { file_path: "/w/tides.ts", old_string: "const limit = 2;", new_string: "const limit = 3;" });

    expect(transcriptEntries([edit])).toEqual([{ kind: "tool", summary: "→ Edit: /w/tides.ts", input: "/w/tides.ts\n\n- const limit = 2;\n+ const limit = 3;" }]);
  });

  it("keeps the arguments of a WebFetch call as pretty JSON input", () => {
    const fetched = used("WebFetch", { url: "https://example.com/tides", prompt: "List the tide times" });

    expect(transcriptEntries([fetched])).toEqual([
      { kind: "tool", summary: "→ WebFetch: https://example.com/tides", input: '{\n  "url": "https://example.com/tides",\n  "prompt": "List the tide times"\n}' },
    ]);
  });

  it("clips the summary of a 150-character Bash command to 100 characters and keeps the whole command as input", () => {
    const command = "x".repeat(150);

    expect(transcriptEntries([used("Bash", { command })])).toEqual([{ kind: "tool", summary: `→ Bash: ${"x".repeat(100)}…`, input: command }]);
  });

  it("keeps the input of a call that has no answer yet", () => {
    const call = out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t9", name: "Bash", input: { command: "sleep 30" } }] } });

    expect(transcriptEntries([call])).toEqual([{ kind: "tool", summary: "→ Bash: sleep 30", input: "sleep 30" }]);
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
    const initEvent = { type: "system", subtype: "init", cwd: "/home/me/runs/r1/v1" };
    const init = out(initEvent);
    const session = { kind: "system", text: "session", json: JSON.stringify(initEvent, null, 2) };

    it.each([
      { name: "Write", input: { file_path: "/home/me/runs/r1/v1/prd-assessment.md", content: "# Assessment" }, summary: "→ Write: prd-assessment.md", shown: "prd-assessment.md\n\n# Assessment" },
      { name: "Bash", input: { command: "cat /home/me/runs/r1/v1/prd.md && ls" }, summary: "→ Bash: cat prd.md && ls", shown: "cat prd.md && ls" },
      { name: "Read", input: { file_path: "/etc/hosts" }, summary: "→ Read: /etc/hosts", shown: '{\n  "file_path": "/etc/hosts"\n}' },
    ])("shows the $name call with $input as $summary and the input $shown", ({ name, input, summary, shown }) => {
      expect(transcriptEntries([init, used(name, input)])).toEqual([session, { kind: "tool", summary, input: shown }]);
    });

    it("drops the folder from the path of a Write call in the input, keeping the content", () => {
      const write = used("Write", { file_path: "/home/me/runs/r1/v1/notes/tides.md", content: "High at 06:12." });

      expect(transcriptEntries([init, write])).toEqual([session, { kind: "tool", summary: "→ Write: notes/tides.md", input: "notes/tides.md\n\nHigh at 06:12." }]);
    });

    it("previews File created successfully at: prd-assessment.json for a Write answer naming the full path, keeping the result exact", () => {
      const call = out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Write", input: { file_path: "/home/me/runs/r1/v1/prd-assessment.json", content: "Scope is clear." } }] } });
      const result = "File created successfully at: /home/me/runs/r1/v1/prd-assessment.json";
      const answer = out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: result }] } });

      expect(transcriptEntries([init, call, answer])).toEqual([
        session,
        { kind: "tool", summary: "→ Write: prd-assessment.json", input: "prd-assessment.json\n\nScope is clear.", preview: "File created successfully at: prd-assessment.json", result },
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

    expect(transcriptEntries([call, answer])).toEqual([{ kind: "tool", summary: "→ Read: src/tides.ts", input: '{\n  "file_path": "src/tides.ts"\n}', result: "12| const limit = 2;" }]);
  });

  it("keeps the path and the full content of a Write call to /w/notes.md as the entry's input", () => {
    const content = "# Notes\nTides at 06:12.\n";
    const call = out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Write", input: { file_path: "/w/notes.md", content } }] } });
    const answer = out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "File created successfully at: /w/notes.md" }] } });

    expect(transcriptEntries([call, answer])).toEqual([
      {
        kind: "tool",
        summary: "→ Write: /w/notes.md",
        input: "/w/notes.md\n\n# Notes\nTides at 06:12.\n",
        result: "File created successfully at: /w/notes.md",
      },
    ]);
  });

  it("marks the Bash call on rm tides.db as an error when its answer, permission denied, is_error", () => {
    const call = out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "rm tides.db" } }] } });
    const answer = out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: "permission denied" }] } });

    expect(transcriptEntries([call, answer])).toEqual([{ kind: "tool", summary: "→ Bash: rm tides.db", input: "rm tides.db", result: "permission denied", isError: true }]);
  });

  it.each([
    { label: "a 150-character command and a 200-character result", command: "x".repeat(150), content: "y".repeat(200), summary: `→ Bash: ${"x".repeat(100)}…`, preview: `${"y".repeat(120)}…` },
    { label: "a multi-line result", command: "ls", content: "first line\nsecond line", summary: "→ Bash: ls", preview: "first line…" },
  ])("clips the summary and previews the first line of the result, keeping the full result, for $label", ({ command, content, summary, preview }) => {
    const call = out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command } }] } });
    const answer = out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content }] } });

    expect(transcriptEntries([call, answer])).toEqual([{ kind: "tool", summary, input: command, preview, result: content }]);
  });

  it("shows the init event with model m-1 and 3 tools as the system entry session · m-1 · 3 tools, keeping the event as JSON", () => {
    const event = { type: "system", subtype: "init", model: "m-1", tools: ["Read", "Bash", "Grep"], cwd: "/w/r1", session_id: "s-1" };

    expect(transcriptEntries([out(event)])).toEqual([{ kind: "system", text: "session · m-1 · 3 tools", json: JSON.stringify(event, null, 2) }]);
  });

  it.each([{ subtype: "hook_started" }, { subtype: "hook_response" }])("shows a system event of subtype $subtype as the system entry $subtype, keeping the event as JSON", ({ subtype }) => {
    const event = { type: "system", subtype, hook_name: "SessionStart" };

    expect(transcriptEntries([out(event)])).toEqual([{ kind: "system", text: subtype, json: JSON.stringify(event, null, 2) }]);
  });

  it("shows an event of the unknown type rate_limit_event as the event entry rate_limit_event, keeping the event as JSON", () => {
    const event = { type: "rate_limit_event", status: "allowed" };

    expect(transcriptEntries([out(event)])).toEqual([{ kind: "event", text: "rate_limit_event", json: JSON.stringify(event, null, 2) }]);
  });

  it("keeps the text block of a user message, Please check the tides., as user", () => {
    const prompt = out({ type: "user", message: { content: [{ type: "text", text: "Please check the tides." }] } });

    expect(transcriptEntries([prompt])).toEqual([{ kind: "user", text: "Please check the tides." }]);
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

  it("keeps the agent's final words, which the result event repeats, as said", () => {
    const final = 'Here.\n{"status":"complete"}';

    expect(transcriptEntries([said("Reading."), said(final), out({ type: "result", result: final, num_turns: 2, duration_ms: 1000, total_cost_usd: 0.01 })])).toEqual([
      { kind: "said", text: "Reading." },
      { kind: "said", text: final },
      { kind: "result", text: "✓ finished — 1.0 s · $0.0100 · 2 turns" },
    ]);
  });

  it("keeps both messages with the same words, Done., as said", () => {
    expect(transcriptEntries([said("Done."), said("Done."), out({ type: "result", result: "Done.", num_turns: 2, duration_ms: 1000, total_cost_usd: 0.01 })])).toEqual([
      { kind: "said", text: "Done." },
      { kind: "said", text: "Done." },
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

  it("shows a stdout line that is a JSON array, [1,2], as raw", () => {
    expect(transcriptEntries([{ stream: "stdout", text: "[1,2]" }])).toEqual([{ kind: "raw", text: "[1,2]" }]);
  });

  it("reads a part with no text in a tool answer as empty, keeping the text of the part before it", () => {
    const call = out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "/w/shot.png" } }] } });
    const answer = out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "caption" }, { type: "image" }] }] } });

    expect(transcriptEntries([call, answer])).toEqual([
      { kind: "tool", summary: "→ Read: /w/shot.png", input: '{\n  "file_path": "/w/shot.png"\n}', preview: "caption…", result: "caption\n" },
    ]);
  });

  it("sums a result line with only a duration of 25300 ms up as ✓ finished — 25.3 s, leaving out the missing cost and turns", () => {
    expect(transcriptEntries([out({ type: "result", result: "All done.", is_error: false, duration_ms: 25300 })])).toEqual([{ kind: "result", text: "✓ finished — 25.3 s" }]);
  });

  it.each([
    { label: "a cost of 0.0123 and 2 turns but no duration", event: { total_cost_usd: 0.0123, num_turns: 2 }, text: "✓ finished — $0.0123 · 2 turns" },
    { label: "is_error true and none of duration, cost and turns", event: { is_error: true }, text: "✗ failed" },
  ])("sums a result line with $label up as $text", ({ event, text }) => {
    expect(transcriptEntries([out({ type: "result", ...event })])).toEqual([{ kind: "result", text }]);
  });
});
