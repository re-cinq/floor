// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import AnswerForm from "./AnswerForm";
import { useAnswer } from "./use-answer";
import type { EarlierAnswers } from "@/socket/studio-connection";
import type { ReportField, ReportOutcome, StandInAction } from "./stand-in-report";

const reviewMode: ReportField = { name: "review_mode", kind: "value", required: false, enum: ["links_only", "whole_diff"] };
const reviewNote: ReportField = { name: "review_note", kind: "value", required: false };
const evidence: ReportField = { name: "evidence", kind: "file", required: false };

const earlierAnswer = (overrides: Partial<EarlierAnswers[number]>): EarlierAnswers[number] => ({
  run: "r1",
  folder: "/runs/code-review-20261205-104549",
  visit: "001-prepare-1",
  iteration: 1,
  reportedAt: "2026-12-05T10:45:49.000Z",
  outcome: "success",
  produced: {},
  ...overrides,
});

function AnswerFormWithAnswer(props: Omit<ComponentProps<typeof AnswerForm>, "answer">) {
  return <AnswerForm {...props} answer={useAnswer(props.actions)} />;
}

const renderFill = (actions: StandInAction[], earlier: EarlierAnswers, report: ReportOutcome = () => undefined) =>
  render(<AnswerFormWithAnswer actions={actions} earlier={earlier} node="prepare" report={report} sendEvent={() => undefined} listFolder={undefined} />);

describe("EarlierFill in AnswerForm", () => {
  it("offers no Fill from combobox when the only earlier answer's outcome shipped is not declared by the actions", () => {
    const actions: StandInAction[] = [{ kind: "report", outcome: "success", fields: [], others: [] }];

    renderFill(actions, [earlierAnswer({ outcome: "shipped" })]);

    expect(screen.queryByRole("combobox", { name: "Fill from" })).toBeNull();
  });

  it("leaves review_mode empty and fills review_note when the earlier answer's per_file is outside the enum", async () => {
    const actions: StandInAction[] = [{ kind: "report", outcome: "success", fields: [reviewMode, reviewNote], others: [] }];
    renderFill(actions, [earlierAnswer({ produced: { review_mode: "per_file", review_note: "Looks fine" } })]);

    await userEvent.click(screen.getByRole("button", { name: "Fill" }));

    expect({
      mode: screen.getByRole<HTMLSelectElement>("combobox", { name: "review_mode" }).value,
      note: screen.getByRole<HTMLInputElement>("textbox", { name: "review_note" }).value,
    }).toEqual({ mode: "", note: "Looks fine" });
  });

  it("fills review_note Second take from the second earlier answer when it is chosen under Fill from", async () => {
    const actions: StandInAction[] = [{ kind: "report", outcome: "success", fields: [reviewNote], others: [] }];
    renderFill(actions, [earlierAnswer({ produced: { review_note: "First take" } }), earlierAnswer({ visit: "002-prepare-2", iteration: 2, produced: { review_note: "Second take" } })]);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Fill from" }), "code-review-20261205-104549 · prepare, round 2 · success");

    await userEvent.click(screen.getByRole("button", { name: "Fill" }));

    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "review_note" }).value).toBe("Second take");
  });

  it("shows evidence on File on disk with the earlier outputs path when that answer's evidence was a path", async () => {
    const path = "/runs/r1/visits/001-prepare-1/outputs/evidence.json";
    const actions: StandInAction[] = [{ kind: "report", outcome: "success", fields: [evidence], others: [] }];
    renderFill(actions, [earlierAnswer({ produced: { evidence: path } })]);

    await userEvent.click(screen.getByRole("button", { name: "Fill" }));

    expect({
      onDisk: within(screen.getByRole("radiogroup", { name: "evidence: give it as" })).queryByRole("radio", { name: "File on disk", checked: true }) !== null,
      path: screen.getByRole<HTMLInputElement>("textbox", { name: "evidence path" }).value,
    }).toEqual({ onDisk: true, path });
  });

  it("reports only review_note Looks fine when the earlier answer's review_mode per_file is outside the enum", async () => {
    const actions: StandInAction[] = [{ kind: "report", outcome: "success", fields: [reviewMode, reviewNote], others: [] }];
    const reported: Parameters<ReportOutcome>[0][] = [];
    renderFill(actions, [earlierAnswer({ produced: { review_mode: "per_file", review_note: "Looks fine" } })], (answer) => reported.push(answer));
    await userEvent.click(screen.getByRole("button", { name: "Fill" }));

    await userEvent.click(screen.getByRole("button", { name: "Report success" }));

    expect(reported.map((answer) => answer.produced)).toEqual([{ review_note: "Looks fine" }]);
  });

  it("reports only review_note when the earlier answer also produced the undeclared old_note", async () => {
    const actions: StandInAction[] = [{ kind: "report", outcome: "success", fields: [reviewNote], others: [] }];
    const reported: Parameters<ReportOutcome>[0][] = [];
    renderFill(actions, [earlierAnswer({ produced: { review_note: "Looks fine", old_note: "stale" } })], (answer) => reported.push(answer));
    await userEvent.click(screen.getByRole("button", { name: "Fill" }));

    await userEvent.click(screen.getByRole("button", { name: "Report success" }));

    expect(reported.map((answer) => answer.produced)).toEqual([{ review_note: "Looks fine" }]);
  });

  it("checks changes_requested and fills review_note Fix it when the earlier answer was changes_requested", async () => {
    const actions: StandInAction[] = [
      { kind: "report", outcome: "success", fields: [reviewNote], others: [] },
      { kind: "report", outcome: "changes_requested", fields: [reviewNote], others: [] },
    ];
    renderFill(actions, [earlierAnswer({ outcome: "changes_requested", produced: { review_note: "Fix it" } })]);

    await userEvent.click(screen.getByRole("button", { name: "Fill" }));

    expect({
      checked: screen.getByRole<HTMLInputElement>("radio", { name: "changes_requested" }).checked,
      note: screen.getByRole<HTMLInputElement>("textbox", { name: "review_note" }).value,
    }).toEqual({ checked: true, note: "Fix it" });
  });

  it("shows the other output evidence on File on disk with the earlier outputs path when that answer's evidence was a path", async () => {
    const path = "/runs/r1/visits/001-prepare-1/outputs/evidence.json";
    const actions: StandInAction[] = [{ kind: "report", outcome: "success", fields: [], others: [evidence] }];
    renderFill(actions, [earlierAnswer({ produced: { evidence: path } })]);

    await userEvent.click(screen.getByRole("button", { name: "Fill" }));

    expect({
      onDisk: within(screen.getByRole("radiogroup", { name: "evidence: give it as" })).queryByRole("radio", { name: "File on disk", checked: true }) !== null,
      path: screen.getByRole<HTMLInputElement>("textbox", { name: "evidence path" }).value,
    }).toEqual({ onDisk: true, path });
  });

  it("reports only review_note when the earlier answer's other output docs_changed maybe is outside its enum yes or no", async () => {
    const docsChanged: ReportField = { name: "docs_changed", kind: "value", required: false, enum: ["yes", "no"] };
    const actions: StandInAction[] = [{ kind: "report", outcome: "success", fields: [reviewNote], others: [docsChanged] }];
    const reported: Parameters<ReportOutcome>[0][] = [];
    renderFill(actions, [earlierAnswer({ produced: { review_note: "Looks fine", docs_changed: "maybe" } })], (answer) => reported.push(answer));
    await userEvent.click(screen.getByRole("button", { name: "Fill" }));

    await userEvent.click(screen.getByRole("button", { name: "Report success" }));

    expect(reported.map((answer) => answer.produced)).toEqual([{ review_note: "Looks fine" }]);
  });
});
