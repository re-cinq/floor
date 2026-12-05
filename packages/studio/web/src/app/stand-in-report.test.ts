import { describe, expect, it } from "vitest";
import { initialSidesOf, refusalOf, shownOf } from "./stand-in-report";

const fields = [
  { name: "review_feedback", required: true },
  { name: "notes", required: false },
];

describe("refusalOf", () => {
  it("names the first empty required field", () => {
    expect(refusalOf(fields, { notes: "fine" })).toBe("review_feedback is required");
  });

  it("returns undefined when every required field is filled", () => {
    expect(refusalOf(fields, { review_feedback: "tighten it" })).toBeUndefined();
  });

  it("returns undefined for annotated given both pasted and picked", () => {
    const fileFields = [{ name: "annotated", kind: "file" as const, required: false }];

    expect(refusalOf(fileFields, { annotated: "pasted text" }, { annotated: "/tmp/annotated.md" })).toBeUndefined();
  });

  it("returns undefined when there are no fields", () => {
    expect(refusalOf([], {})).toBeUndefined();
  });
});

describe("shownOf and initialSidesOf", () => {
  const files = [
    { name: "draft", kind: "file" as const, required: false },
    { name: "log", kind: "file" as const, required: false },
    { name: "note", kind: "value" as const, required: false },
  ];

  it("starts a file on disk unless only text was entered for it", () => {
    expect(initialSidesOf(files, { draft: "text", log: "text", note: "n" }, { log: "/tmp/log" })).toEqual({ draft: "paste", log: "disk" });
  });

  it("drops the hidden side of each file and keeps value fields", () => {
    const sides = { draft: "paste" as const, log: "disk" as const };

    expect(shownOf(files, sides, { draft: "text", log: "stale", note: "n" }, { draft: "/stale", log: "/tmp/log" })).toEqual({
      entered: { draft: "text", note: "n" },
      picked: { log: "/tmp/log" },
    });
  });

  it("drops the pasted text of draft when draft has no side yet, as it shows on disk", () => {
    expect(shownOf(files, {}, { draft: "text" }, { draft: "/tmp/draft.md" })).toEqual({ entered: {}, picked: { draft: "/tmp/draft.md" } });
  });
});
