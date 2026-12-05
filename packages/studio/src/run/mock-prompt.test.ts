import { describe, expect, it } from "vitest";
import type { GivenNeed } from "../protocol.js";
import type { OutcomeField } from "../test-run/outcome-fields.js";
import { mockPromptOf } from "./mock-prompt.js";

function promptWith(fields: OutcomeField[], given: GivenNeed[] = [], others: OutcomeField[] = []): string {
  return mockPromptOf({
    stationDescription: "Reviews the pull request.",
    action: { kind: "report", outcome: "approved", description: "The diff is fine.", fields, others },
    given,
  });
}

describe("mockPromptOf", () => {
  it("names review_note with no allowed text when it has no description or enum", () => {
    expect(promptWith([{ name: "review_note", kind: "value", required: false }]).split("\n")).toContain("- review_note (value, optional)");
  });

  it("ends asking for one JSON object of produced and files and nothing else", () => {
    expect(promptWith([]).split("\n").at(-1)).toBe('Reply with ONE JSON object {"produced": {...}, "files": {...}} and nothing else.');
  });

  it("asks to put value text under produced and file text under files just before the last line", () => {
    expect(promptWith([]).split("\n").at(-2)).toBe(
      'Put each value field\'s text under "produced" and each file field\'s whole text under "files"; make the content up, only the format is checked.',
    );
  });

  it("carries the station description and the outcome with its description", () => {
    expect(promptWith([]).split("\n")).toEqual(expect.arrayContaining(["Station: Reviews the pull request.", "Outcome: approved - The diff is fine."]));
  });

  it("describes required file test_evidence at outputs/test_evidence.json as JSON text", () => {
    const field: OutcomeField = {
      name: "test_evidence",
      kind: "file",
      required: true,
      path: "outputs/test_evidence.json",
      description: "The packet of the pull request's tests, as JSON.",
    };

    expect(promptWith([field]).split("\n")).toContain(
      "- test_evidence (file outputs/test_evidence.json, required): The packet of the pull request's tests, as JSON. The text must be JSON.",
    );
  });

  it("lists links_only and whole_diff as the allowed values of review_mode", () => {
    const field: OutcomeField = { name: "review_mode", kind: "value", required: false, enum: ["links_only", "whole_diff"] };

    expect(promptWith([field]).split("\n")).toContain("- review_mode (value, optional, allowed: links_only, whole_diff)");
  });

  it("shows the given file need pull_request with its text, not its path", () => {
    const given: GivenNeed[] = [{ name: "pull_request", kind: "file", ref: "inputs/pr.txt", text: "#42" }];

    expect(promptWith([], given).split("\n")).toContain("- pull_request: #42");
  });

  it("shows the given value need pull_request with its value #42, which it holds as its ref", () => {
    const given: GivenNeed[] = [{ name: "pull_request", kind: "value", ref: "#42", size: 3 }];

    expect(promptWith([], given).split("\n")).toContain("- pull_request: #42");
  });

  it.each<{ label: string; state: Partial<GivenNeed>; expectedLine: string }>([
    { label: "missing", state: { missing: true }, expectedLine: "- pull_request: (missing)" },
    { label: "binary", state: { binary: true }, expectedLine: "- pull_request: (binary, not shown)" },
    { label: "unreadable", state: { unreadable: "EACCES" }, expectedLine: "- pull_request: (unreadable: EACCES)" },
    { label: "cut with text", state: { text: "#42", cut: true }, expectedLine: "- pull_request: #42 (cut)" },
  ])("shows the given need pull_request as $label", ({ state, expectedLine }) => {
    const given: GivenNeed[] = [{ name: "pull_request", kind: "value", ref: "pull_request", ...state }];

    expect(promptWith([], given).split("\n")).toContain(expectedLine);
  });

  it("names the outcome approved alone when it has no description", () => {
    const prompt = mockPromptOf({ action: { kind: "report", outcome: "approved", fields: [], others: [] }, stationDescription: "Reviews the pull request.", given: [] });

    expect(prompt.split("\n")).toContain("Outcome: approved");
  });

  it("starts with the Outcome line when the station has no description", () => {
    const prompt = mockPromptOf({ action: { kind: "report", outcome: "approved", description: "The diff is fine.", fields: [], others: [] }, given: [] });

    expect(prompt.split("\n")[0]).toBe("Outcome: approved - The diff is fine.");
  });

  it("describes review_note as an optional value with its description and no enum", () => {
    const field: OutcomeField = { name: "review_note", kind: "value", required: false, description: "Why it passed." };

    expect(promptWith([field]).split("\n")).toContain("- review_note (value, optional): Why it passed.");
  });

  it("describes required file notes without a path as just a file", () => {
    const field: OutcomeField = { name: "notes", kind: "file", required: true };

    expect(promptWith([field]).split("\n")).toContain("- notes (file, required)");
  });

  it("adds no JSON sentence to file notes at outputs/notes.md", () => {
    const field: OutcomeField = { name: "notes", kind: "file", required: true, path: "outputs/notes.md" };

    expect(promptWith([field]).split("\n")).toContain("- notes (file outputs/notes.md, required)");
  });

  it("leaves out the Other outputs line when the action has no others", () => {
    expect(promptWith([{ name: "review_note", kind: "value", required: false }]).split("\n")).not.toContain("Other outputs, read by no later station:");
  });

  it("lists docs_changed after the fields under the Other outputs line, before the given needs", () => {
    const fields: OutcomeField[] = [{ name: "review_note", kind: "value", required: false }];
    const others: OutcomeField[] = [{ name: "docs_changed", kind: "value", required: false, enum: ["yes", "no"], description: "Whether docs changed." }];
    const lines = promptWith(fields, [], others).split("\n");
    const start = lines.indexOf("- review_note (value, optional)");

    expect(lines.slice(start + 1, start + 4)).toEqual([
      "Other outputs, read by no later station:",
      "- docs_changed (value, optional, allowed: yes, no): Whether docs changed.",
      "Given to the station:",
    ]);
  });
});
