import { describe, expect, it } from "vitest";
import { runPreviewRequest, runStartRequest } from "./protocol.js";

const BASE_FIELDS = {
  id: "r1",
  line: "flow",
  node: "work",
  fixture: { ticket: "ENG-1" },
  folder: "/tmp/run-1",
  permission: "acceptEdits",
} as const;

describe("run request schemas with model and effort", () => {
  it.each([
    { name: "run.preview", schema: runPreviewRequest, type: "run.preview" },
    { name: "run.start", schema: runStartRequest, type: "run.start" },
  ])("accepts optional model and effort on $name", ({ schema, type }) => {
    const parsed = schema.safeParse({ ...BASE_FIELDS, type, model: "claude-haiku-5-5", effort: "high" });

    expect(parsed.success).toBe(true);
  });

  it.each([
    { name: "run.preview", schema: runPreviewRequest, type: "run.preview" },
    { name: "run.start", schema: runStartRequest, type: "run.start" },
  ])("rejects effort outside low/medium/high on $name", ({ schema, type }) => {
    const parsed = schema.safeParse({ ...BASE_FIELDS, type, effort: "max" });
    const issues = parsed.success ? [] : parsed.error.issues;
    const effortIssue = issues.some((issue) => issue.path.includes("effort"));

    expect({ success: parsed.success, effortIssue }).toEqual({ success: false, effortIssue: true });
  });
});
