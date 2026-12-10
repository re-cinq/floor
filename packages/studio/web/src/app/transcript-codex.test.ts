import { describe, expect, it } from "vitest";
import { transcriptEntries } from "./transcript-entries";
import { out, typed } from "./transcript-fixtures";

describe("transcriptEntries on Codex lines", () => {
  it("shows a Codex command bash -lc ls once, as the completed tool entry, when item.started is followed by item.completed", () => {
    const started = { id: "item_1", type: "command_execution", command: "bash -lc ls", aggregated_output: "", exit_code: null, status: "in_progress" };
    const completed = { ...started, aggregated_output: "a.txt\n", exit_code: 0, status: "completed" };

    expect(transcriptEntries([typed("item.started", { item: started }), typed("item.completed", { item: completed })])).toEqual([
      { kind: "tool", summary: "→ shell: bash -lc ls", input: "bash -lc ls", preview: "a.txt…", result: "a.txt\n" },
    ]);
  });

  it("shows a Codex command bash -lc ls with no item.completed yet as a tool entry without a result", () => {
    const running = { id: "item_1", type: "command_execution", command: "bash -lc ls", aggregated_output: "", exit_code: null, status: "in_progress" };

    expect(transcriptEntries([typed("item.started", { item: running })])).toEqual([{ kind: "tool", summary: "→ shell: bash -lc ls", input: "bash -lc ls" }]);
  });

  it("marks a Codex command cat missing.txt as an error when item.completed has exit_code 1", () => {
    const failed = { id: "item_2", type: "command_execution", command: "cat missing.txt", aggregated_output: "no such file", exit_code: 1, status: "failed" };

    expect(transcriptEntries([typed("item.completed", { item: failed })])).toEqual([
      { kind: "tool", summary: "→ shell: cat missing.txt", input: "cat missing.txt", result: "no such file", isError: true },
    ]);
  });

  it("shows a Codex turn.failed with the message The 'gpt-x' model is not supported. as a failed result entry", () => {
    const failedTurn = typed("turn.failed", { error: { message: "The 'gpt-x' model is not supported." } });

    expect(transcriptEntries([failedTurn])).toEqual([{ kind: "result", text: "✗ failed — The 'gpt-x' model is not supported." }]);
  });

  it("shows a top-level Codex error with the message The 'gpt-x' model is not supported. as an error entry", () => {
    expect(transcriptEntries([typed("error", { message: "The 'gpt-x' model is not supported." })])).toEqual([{ kind: "error", text: "The 'gpt-x' model is not supported." }]);
  });

  it("shows a Codex error item with the message Model metadata for gpt-x not found. as an error entry", () => {
    const errorItem = { id: "item_0", type: "error", message: "Model metadata for `gpt-x` not found." };

    expect(transcriptEntries([typed("item.completed", { item: errorItem })])).toEqual([{ kind: "error", text: "Model metadata for `gpt-x` not found." }]);
  });

  it.each(["thread.started", "turn.started"])("shows no row for a Codex %s line", (type) => {
    expect(transcriptEntries([typed(type, { thread_id: "01a13b9c" })])).toEqual([]);
  });

  it("shows a Codex agent_message item, done, as said", () => {
    expect(transcriptEntries([typed("item.completed", { item: { id: "item_6", type: "agent_message", text: "done" } })])).toEqual([{ kind: "said", text: "done" }]);
  });

  it("shows a Codex reasoning item, **Reading the file**, as thinking", () => {
    expect(transcriptEntries([typed("item.completed", { item: { id: "item_2", type: "reasoning", text: "**Reading the file**" } })])).toEqual([{ kind: "thinking", text: "**Reading the file**" }]);
  });

  it("shows a Codex file_change item adding /w/b.txt and updating /w/c.txt as one tool entry with the status completed as result", () => {
    const changes = [{ path: "/w/b.txt", kind: "add" }, { path: "/w/c.txt", kind: "update" }];

    expect(transcriptEntries([typed("item.completed", { item: { id: "item_3", type: "file_change", changes, status: "completed" } })])).toEqual([
      { kind: "tool", summary: "→ add /w/b.txt, update /w/c.txt", result: "completed" },
    ]);
  });

  it("marks a Codex file_change item adding /w/b.txt as an error with the result failed when its status is failed", () => {
    const codexItem = { id: "item_3", type: "file_change", changes: [{ path: "/w/b.txt", kind: "add" }], status: "failed" };

    expect(transcriptEntries([typed("item.completed", { item: codexItem })])).toEqual([{ kind: "tool", summary: "→ add /w/b.txt", result: "failed", isError: true }]);
  });

  it("shows a Codex mcp_tool_call to lore.search as a tool entry with the arguments as pretty JSON input and the 3 hits text as result", () => {
    const codexItem = { id: "item_4", type: "mcp_tool_call", server: "lore", tool: "search", arguments: { query: "x" }, result: { content: [{ type: "text", text: "3 hits" }] }, status: "completed" };

    expect(transcriptEntries([typed("item.completed", { item: codexItem })])).toEqual([{ kind: "tool", summary: "→ lore.search", input: '{\n  "query": "x"\n}', result: "3 hits" }]);
  });

  it("shows a Codex mcp_tool_call to lore.search that is still in_progress as a tool entry without a result", () => {
    const codexItem = { id: "item_4", type: "mcp_tool_call", server: "lore", tool: "search", arguments: { query: "x" }, status: "in_progress" };

    expect(transcriptEntries([typed("item.started", { item: codexItem })])).toEqual([{ kind: "tool", summary: "→ lore.search", input: '{\n  "query": "x"\n}' }]);
  });

  it("marks a failed Codex mcp_tool_call to lore.search as an error, with the message server lore not found as result", () => {
    const codexItem = { id: "item_4", type: "mcp_tool_call", server: "lore", tool: "search", arguments: { query: "x" }, error: { message: "server lore not found" }, status: "failed" };

    expect(transcriptEntries([typed("item.completed", { item: codexItem })])).toEqual([
      { kind: "tool", summary: "→ lore.search", input: '{\n  "query": "x"\n}', result: "server lore not found", isError: true },
    ]);
  });

  it("shows a completed Codex web_search item for tide times as a tool entry with the result done", () => {
    expect(transcriptEntries([typed("item.completed", { item: { id: "item_5", type: "web_search", query: "tide times" } })])).toEqual([
      { kind: "tool", summary: "→ web search: tide times", result: "done" },
    ]);
  });

  it("shows a Codex web_search item for tide times with no item.completed yet as a tool entry without a result", () => {
    expect(transcriptEntries([typed("item.started", { item: { id: "item_5", type: "web_search", query: "tide times" } })])).toEqual([
      { kind: "tool", summary: "→ web search: tide times" },
    ]);
  });

  it("sums a Codex turn of 7742 input tokens and 5 output tokens up as ✓ finished — 7,742 tokens in · 5 out", () => {
    const completedTurn = typed("turn.completed", { usage: { input_tokens: 7742, cached_input_tokens: 6400, output_tokens: 5 } });

    expect(transcriptEntries([completedTurn])).toEqual([{ kind: "result", text: "✓ finished — 7,742 tokens in · 5 out" }]);
  });

  it("sums a Codex turn.completed with no usage up as ✓ finished", () => {
    expect(transcriptEntries([typed("turn.completed", {})])).toEqual([{ kind: "result", text: "✓ finished" }]);
  });

  it("shows a Codex item.completed of the unknown item type unheard_of as the event entry item.completed, keeping the event as JSON", () => {
    const event = { type: "item.completed", codexItem: { id: "item_7", type: "unheard_of" } };

    expect(transcriptEntries([out(event)])).toEqual([{ kind: "event", text: "item.completed", json: JSON.stringify(event, null, 2) }]);
  });

  it("shows a Codex lifecycle line of the unknown type turn.paused as the event entry turn.paused, keeping the event as JSON", () => {
    const event = { type: "turn.paused" };

    expect(transcriptEntries([out(event)])).toEqual([{ kind: "event", text: "turn.paused", json: JSON.stringify(event, null, 2) }]);
  });

  it("shows a Codex file_change item with no changes list as the tool entry → file change", () => {
    const codexItem = { id: "item_3", type: "file_change", status: "completed" };

    expect(transcriptEntries([typed("item.completed", { item: codexItem })])).toEqual([{ kind: "tool", summary: "→ file change", result: "completed" }]);
  });
});
