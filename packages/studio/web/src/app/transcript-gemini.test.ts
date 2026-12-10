import { describe, expect, it } from "vitest";
import { transcriptEntries } from "./transcript-entries";
import { out, typed } from "./transcript-fixtures";

describe("transcriptEntries on Gemini lines", () => {
  it("marks a Gemini read_file call on /w/a.md as an error, with the message File not found: /w/a.md as result, when its tool_result has status error", () => {
    const call = typed("tool_use", { tool_id: "read_file__call_1", tool_name: "read_file", parameters: { file_path: "/w/a.md" } });
    const answer = typed("tool_result", { tool_id: "read_file__call_1", status: "error", output: "", error: { type: "file_not_found", message: "File not found: /w/a.md" } });

    expect(transcriptEntries([call, answer])).toEqual([
      { kind: "tool", summary: "→ read_file: /w/a.md", input: '{\n  "file_path": "/w/a.md"\n}', result: "File not found: /w/a.md", isError: true },
    ]);
  });

  it.each([
    { label: "failed, as an error entry with the message Permission denied", fields: { status: "error", output: "", error: { type: "denied", message: "Permission denied" } }, entries: [{ kind: "error", text: "Permission denied" }] },
    { label: "succeeded, as nothing", fields: { status: "success", output: "12 lines" }, entries: [] },
  ])("shows a Gemini tool_result matching no call, when it $label", ({ fields, entries }) => {
    expect(transcriptEntries([typed("tool_result", { tool_id: "ghost__call_9", ...fields })])).toEqual(entries);
  });

  it("sums a Gemini run that hit its turn limit up as ✗ failed — 5.0 s · Reached max turns, never $NaN", () => {
    const failedRun = typed("result", { status: "error", error: { type: "FatalTurnLimitedError", message: "Reached max turns" }, stats: { duration_ms: 5000 } });

    expect(transcriptEntries([failedRun])).toEqual([{ kind: "result", text: "✗ failed — 5.0 s · Reached max turns" }]);
  });

  it("shows the Gemini init event with model gemini-4-hydrogen as the system entry session · gemini-4-hydrogen, keeping the event as JSON", () => {
    const event = { type: "init", model: "gemini-4-hydrogen", session_id: "e9292e3f" };

    expect(transcriptEntries([out(event)])).toEqual([{ kind: "system", text: "session · gemini-4-hydrogen", json: JSON.stringify(event, null, 2) }]);
  });

  it("shows a Gemini user message, You make a team's daily Slack digest easy to read., as user", () => {
    const prompt = typed("message", { role: "user", content: "You make a team's daily Slack digest easy to read." });

    expect(transcriptEntries([prompt])).toEqual([{ kind: "user", text: "You make a team's daily Slack digest easy to read." }]);
  });

  it("joins consecutive Gemini assistant delta pieces into one said entry", () => {
    const pieces = ["Wrote `digest.md` in Slack mrkdwn, ", "preserving the title."].map((content) => typed("message", { role: "assistant", delta: true, content }));

    expect(transcriptEntries(pieces)).toEqual([{ kind: "said", text: "Wrote `digest.md` in Slack mrkdwn, preserving the title." }]);
  });

  it("keeps Gemini assistant pieces on either side of a read_file call as two said entries", () => {
    const piece = (content: string) => typed("message", { role: "assistant", delta: true, content });
    const call = typed("tool_use", { tool_id: "read_file__call_1", tool_name: "read_file", parameters: { file_path: "/w/digest.md" } });
    const answer = typed("tool_result", { tool_id: "read_file__call_1", status: "success", output: "*team*" });

    expect(transcriptEntries([piece("Reading "), piece("the digest."), call, answer, piece("Done "), piece("now.")])).toEqual([
      { kind: "said", text: "Reading the digest." },
      { kind: "tool", summary: "→ read_file: /w/digest.md", input: '{\n  "file_path": "/w/digest.md"\n}', result: "*team*" },
      { kind: "said", text: "Done now." },
    ]);
  });

  it("does not merge a stderr line that looks like a Gemini assistant piece into the said entry before it", () => {
    const piece = { role: "assistant", type: "message", delta: true, content: "more" };
    const stderrPiece = { stream: "stderr" as const, text: JSON.stringify(piece) };

    expect(transcriptEntries([typed("message", { role: "assistant", delta: true, content: "Hello" }), stderrPiece])).toEqual([
      { kind: "said", text: "Hello" },
      { kind: "error", text: stderrPiece.text },
    ]);
  });

  it.each([
    { label: "no output", answer: { status: "success" } },
    { label: "an empty output", answer: { status: "success", output: "" } },
  ])("shows a Gemini write_file call on /w/digest.md answered with $label as a tool entry previewing (no output)", ({ answer }) => {
    const call = typed("tool_use", { tool_id: "write_file__call_1", tool_name: "write_file", parameters: { file_path: "/w/digest.md", content: "*team*\n" } });

    expect(transcriptEntries([call, typed("tool_result", { tool_id: "write_file__call_1", ...answer })])).toEqual([
      { kind: "tool", summary: "→ write_file: /w/digest.md", input: "/w/digest.md\n\n*team*\n", preview: "(no output)" },
    ]);
  });

  it("keeps the old and new text of a Gemini replace call on /w/tides.ts as the entry's input", () => {
    const call = typed("tool_use", { tool_id: "replace__call_2", tool_name: "replace", parameters: { file_path: "/w/tides.ts", old_string: "const limit = 2;", new_string: "const limit = 3;" } });

    expect(transcriptEntries([call])).toEqual([{ kind: "tool", summary: "→ replace: /w/tides.ts", input: "/w/tides.ts\n\n- const limit = 2;\n+ const limit = 3;" }]);
  });

  it("shows a Gemini run_shell_command call on git status as the summary and the command as input", () => {
    const call = typed("tool_use", { tool_id: "run_shell_command__call_3", tool_name: "run_shell_command", parameters: { command: "git status" } });

    expect(transcriptEntries([call])).toEqual([{ kind: "tool", summary: "→ run_shell_command: git status", input: "git status" }]);
  });

  it("sums a Gemini run of 9120 tokens and 2 tool calls in 28200 ms up as ✓ finished — 28.2 s · 9,120 tokens · 2 tool calls, with no $", () => {
    const finishedRun = typed("result", { status: "success", stats: { total_tokens: 9120, duration_ms: 28200, tool_calls: 2 } });

    expect(transcriptEntries([finishedRun])).toEqual([{ kind: "result", text: "✓ finished — 28.2 s · 9,120 tokens · 2 tool calls" }]);
  });

  it.each([
    { label: "1 tool call", stats: { duration_ms: 5000, total_tokens: 100, tool_calls: 1 }, text: "✓ finished — 5.0 s · 100 tokens · 1 tool call" },
    { label: "only a duration of 5000 ms", stats: { duration_ms: 5000 }, text: "✓ finished — 5.0 s" },
    { label: "no stats", stats: undefined, text: "✓ finished" },
  ])("sums a successful Gemini run with $label up as $text", ({ stats, text }) => {
    expect(transcriptEntries([typed("result", { status: "success", stats })])).toEqual([{ kind: "result", text }]);
  });
});
