// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import StandInReportForm from "./StandInReportForm";
import type { ReportField } from "./stand-in-report";

describe("StandInReportForm", () => {
  it("offers an empty choice, links_only and whole_diff in the review_mode combobox when review_mode has that enum", () => {
    const fields: ReportField[] = [{ name: "review_mode", kind: "value", required: true, enum: ["links_only", "whole_diff"] }];

    render(<StandInReportForm outcome="reviewed" fields={fields} report={() => undefined} listFolder={undefined} />);

    const options = within(screen.getByRole("combobox", { name: "review_mode" })).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["", "links_only", "whole_diff"]);
  });

  it("describes the review_mode combobox with its description when review_mode has one", () => {
    const description = "How much of the change the reviewer reads.";
    const fields: ReportField[] = [{ name: "review_mode", kind: "value", required: true, enum: ["links_only", "whole_diff"], description }];

    render(<StandInReportForm outcome="reviewed" fields={fields} report={() => undefined} listFolder={undefined} />);

    expect(screen.queryByRole("combobox", { name: "review_mode", description })).not.toBeNull();
  });

  it.each([
    { field: { name: "summary", kind: "value", required: false, description: "One line for the release notes." } satisfies ReportField, name: "summary" },
    { field: { name: "test_evidence", kind: "file", required: false, description: "The test runner's output." } satisfies ReportField, name: "test_evidence (paste)" },
  ])("describes the $name textbox with its description when the $field.kind field has one", ({ field, name }) => {
    const fields: ReportField[] = [field];

    render(<StandInReportForm outcome="reviewed" fields={fields} report={() => undefined} listFolder={undefined} />);

    expect(screen.queryByRole("textbox", { name, description: field.description })).not.toBeNull();
  });

  it.each([
    { field: { name: "summary", kind: "value", required: false } satisfies ReportField, role: "textbox" },
    { field: { name: "review_mode", kind: "value", required: false, enum: ["links_only"] } satisfies ReportField, role: "combobox" },
  ])("leaves the $field.name $role without aria-describedby when the field has no description", ({ field, role }) => {
    render(<StandInReportForm outcome="reviewed" fields={[field]} report={() => undefined} listFolder={undefined} />);

    expect(screen.getByRole(role, { name: field.name }).getAttribute("aria-describedby")).toBeNull();
  });

  it("groups the review_feedback textbox under the changes_requested group described by its description", () => {
    const description = "The draft needs another pass; say what to change.";
    const fields: ReportField[] = [{ name: "review_feedback", kind: "value", required: true }];

    render(<StandInReportForm outcome="changes_requested" description={description} fields={fields} report={() => undefined} listFolder={undefined} />);

    const group = screen.getByRole("group", { name: "changes_requested", description });
    expect(within(group).queryByRole("textbox", { name: "review_feedback" })).not.toBeNull();
  });

  it("leaves the reviewed group without aria-describedby when the outcome has no description", () => {
    render(<StandInReportForm outcome="reviewed" fields={[]} report={() => undefined} listFolder={undefined} />);

    expect(screen.getByRole("group", { name: "reviewed" }).getAttribute("aria-describedby")).toBeNull();
  });

  it("refuses with review_mode is required and reports nothing when the required review_mode is left empty", async () => {
    const fields: ReportField[] = [{ name: "review_mode", kind: "value", required: true, enum: ["links_only", "whole_diff"] }];
    const reported: unknown[] = [];
    render(<StandInReportForm outcome="reviewed" fields={fields} report={(report) => void reported.push(report)} listFolder={undefined} />);

    await userEvent.click(screen.getByRole("button", { name: "reviewed" }));

    expect({ alert: screen.getByRole("alert").textContent, reported }).toEqual({ alert: "review_mode is required", reported: [] });
  });

  it("reports review_mode whole_diff with the reviewed outcome when whole_diff is picked", async () => {
    const fields: ReportField[] = [{ name: "review_mode", kind: "value", required: true, enum: ["links_only", "whole_diff"] }];
    const reported: unknown[] = [];
    render(<StandInReportForm outcome="reviewed" fields={fields} report={(report) => void reported.push(report)} listFolder={undefined} />);

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "review_mode" }), "whole_diff");
    await userEvent.click(screen.getByRole("button", { name: "reviewed" }));

    expect(reported).toEqual([{ outcome: "reviewed", produced: { review_mode: "whole_diff" }, files: {} }]);
  });
});
