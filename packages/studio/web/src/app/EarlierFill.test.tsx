// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import AnswerForm from "./AnswerForm";
import { useAnswer } from "./use-answer";
import type { EarlierAnswers } from "@/socket/studio-connection";
import type { ReportField, StandInAction } from "./stand-in-report";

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

const renderFill = (actions: StandInAction[], earlier: EarlierAnswers) =>
  render(<AnswerFormWithAnswer actions={actions} earlier={earlier} node="prepare" report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);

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
      mode: (screen.getByRole("combobox", { name: "review_mode" }) as HTMLSelectElement).value,
      note: (screen.getByRole("textbox", { name: "review_note" }) as HTMLInputElement).value,
    }).toEqual({ mode: "", note: "Looks fine" });
  });

  it("shows evidence on File on disk with the earlier outputs path when that answer's evidence was a path", async () => {
    const path = "/runs/r1/visits/001-prepare-1/outputs/evidence.json";
    const actions: StandInAction[] = [{ kind: "report", outcome: "success", fields: [evidence], others: [] }];
    renderFill(actions, [earlierAnswer({ produced: { evidence: path } })]);

    await userEvent.click(screen.getByRole("button", { name: "Fill" }));

    expect({
      onDisk: within(screen.getByRole("radiogroup", { name: "evidence: give it as" })).queryByRole("radio", { name: "File on disk", checked: true }) !== null,
      path: (screen.getByRole("textbox", { name: "evidence path" }) as HTMLInputElement).value,
    }).toEqual({ onDisk: true, path });
  });
});
