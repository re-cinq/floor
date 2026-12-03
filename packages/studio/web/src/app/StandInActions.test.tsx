// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { TestReadResult } from "@/socket/studio-connection";
import StandInActions from "./StandInActions";

type StandInAction = TestReadResult["actions"][string][number];

describe("StandInActions", () => {
  it("titles a fieldless outcome's button with its description, and leaves one without a description untitled", () => {
    const actions: StandInAction[] = [
      { kind: "report", outcome: "superseded", description: "A newer change replaces this one; nothing to review.", fields: [], others: [] },
      { kind: "report", outcome: "whole_diff", fields: [], others: [] },
    ];

    render(<StandInActions actions={actions} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);

    const buttons = [screen.getByRole("button", { name: "superseded" }), screen.getByRole("button", { name: "whole_diff" })];
    expect(buttons.map((button) => button.getAttribute("title"))).toEqual(["A newer change replaces this one; nothing to review.", null]);
  });

  it("puts the fieldless superseded and whole_diff buttons in one row after the changes_requested group", () => {
    const actions: StandInAction[] = [
      { kind: "report", outcome: "superseded", fields: [], others: [] },
      { kind: "report", outcome: "changes_requested", fields: [{ name: "review_feedback", kind: "value", required: true }], others: [] },
      { kind: "report", outcome: "whole_diff", fields: [], others: [] },
    ];

    render(<StandInActions actions={actions} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);

    const group = screen.getByRole("group", { name: "changes_requested" });
    const superseded = screen.getByRole("button", { name: "superseded" });
    const wholeDiff = screen.getByRole("button", { name: "whole_diff" });
    expect({
      sameRow: superseded.parentElement === wholeDiff.parentElement,
      rowHoldsOnlyButtons: !superseded.parentElement?.contains(group),
      afterGroup: Boolean(group.compareDocumentPosition(superseded) & Node.DOCUMENT_POSITION_FOLLOWING),
    }).toEqual({ sameRow: true, rowHoldsOnlyButtons: true, afterGroup: true });
  });

  it("describes the changes_requested group with the outcome's description when the action has one", () => {
    const description = "The draft needs another pass; say what to change.";
    const actions: StandInAction[] = [
      { kind: "report", outcome: "changes_requested", description, fields: [{ name: "review_feedback", kind: "value", required: true }], others: [] },
    ];

    render(<StandInActions actions={actions} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);

    expect(screen.getByRole("group", { name: "changes_requested", description })).toBeTruthy();
  });
});
