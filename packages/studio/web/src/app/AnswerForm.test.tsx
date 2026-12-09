// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import AnswerForm from "./AnswerForm";
import { useAnswer } from "./use-answer";
import type { ReportField, StandInAction } from "./stand-in-report";

const reviewMode: ReportField = { name: "review_mode", kind: "value", required: true, enum: ["links_only", "whole_diff"] };
const reviewFeedback: ReportField = { name: "review_feedback", kind: "value", required: true };

const reviewActions: StandInAction[] = [
  { kind: "report", outcome: "reviewed", fields: [reviewMode], others: [] },
  { kind: "report", outcome: "changes_requested", fields: [reviewFeedback], others: [] },
];

function AnswerFormWithAnswer(props: Omit<ComponentProps<typeof AnswerForm>, "answer">) {
  return <AnswerForm {...props} answer={useAnswer(props.actions)} />;
}

describe("AnswerForm", () => {
  it("offers an empty choice, links_only and whole_diff in the review_mode combobox when review_mode has that enum", () => {
    render(<AnswerFormWithAnswer actions={reviewActions} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);

    const options = within(screen.getByRole("combobox", { name: "review_mode" })).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["", "links_only", "whole_diff"]);
  });

  it("describes the review_mode combobox with its description when review_mode has one", () => {
    const description = "How much of the change the reviewer reads.";
    const actions: StandInAction[] = [{ kind: "report", outcome: "reviewed", fields: [{ ...reviewMode, description }], others: [] }];

    render(<AnswerFormWithAnswer actions={actions} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);

    expect(screen.queryByRole("combobox", { name: "review_mode", description })).not.toBeNull();
  });

  it("describes the review_feedback textbox with its description when the changes_requested radio is chosen", async () => {
    const description = "What the author should change.";
    const actions: StandInAction[] = [{ kind: "report", outcome: "changes_requested", fields: [{ ...reviewFeedback, description }], others: [] }];
    render(<AnswerFormWithAnswer actions={actions} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);

    await userEvent.click(screen.getByRole("radio", { name: "changes_requested" }));

    expect(screen.queryByRole("textbox", { name: "review_feedback", description })).not.toBeNull();
  });

  it("describes the changes_requested radio with the outcome's description when the action has one", () => {
    const description = "The draft needs another pass; say what to change.";
    const actions: StandInAction[] = [{ kind: "report", outcome: "changes_requested", description, fields: [reviewFeedback], others: [] }];

    render(<AnswerFormWithAnswer actions={actions} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);

    expect(screen.queryByRole("radio", { name: "changes_requested", description })).not.toBeNull();
  });

  it("leaves the reviewed radio without aria-describedby when the outcome has no description", () => {
    const actions: StandInAction[] = [{ kind: "report", outcome: "reviewed", fields: [], others: [] }];

    render(<AnswerFormWithAnswer actions={actions} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);

    expect(screen.getByRole("radio", { name: "reviewed" }).getAttribute("aria-describedby")).toBeNull();
  });

  it("chooses reviewed by default and labels the button Report reviewed when reviewed is the first action", () => {
    render(<AnswerFormWithAnswer actions={reviewActions} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);

    const radio = screen.getByRole("radio", { name: "reviewed" }) as HTMLInputElement;
    expect({ checked: radio.checked, button: screen.queryByRole("button", { name: "Report reviewed" }) !== null }).toEqual({ checked: true, button: true });
  });

  it("relabels the button Report changes_requested when the changes_requested radio is chosen", async () => {
    render(<AnswerFormWithAnswer actions={reviewActions} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);

    await userEvent.click(screen.getByRole("radio", { name: "changes_requested" }));

    expect(screen.queryByRole("button", { name: "Report changes_requested" })).not.toBeNull();
  });

  it("shows review_feedback and hides review_mode when the changes_requested radio is chosen", async () => {
    render(<AnswerFormWithAnswer actions={reviewActions} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);

    await userEvent.click(screen.getByRole("radio", { name: "changes_requested" }));

    expect({
      feedback: screen.queryByRole("textbox", { name: "review_feedback" }) !== null,
      mode: screen.queryByRole("combobox", { name: "review_mode" }) !== null,
    }).toEqual({ feedback: true, mode: false });
  });

  it("refuses with review_mode is required and reports nothing when the required review_mode is left empty", async () => {
    const reported: unknown[] = [];
    render(<AnswerFormWithAnswer actions={reviewActions} report={(report) => void reported.push(report)} sendEvent={() => undefined} listFolder={undefined} />);

    await userEvent.click(screen.getByRole("button", { name: "Report reviewed" }));

    expect({ alert: screen.getByRole("alert").textContent, reported }).toEqual({ alert: "review_mode is required", reported: [] });
  });

  it("clears the review_mode is required alert when the changes_requested radio is chosen after it", async () => {
    render(<AnswerFormWithAnswer actions={reviewActions} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);
    await userEvent.click(screen.getByRole("button", { name: "Report reviewed" }));

    await userEvent.click(screen.getByRole("radio", { name: "changes_requested" }));

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reports review_mode whole_diff with the reviewed outcome when whole_diff is picked", async () => {
    const reported: unknown[] = [];
    render(<AnswerFormWithAnswer actions={reviewActions} report={(report) => void reported.push(report)} sendEvent={() => undefined} listFolder={undefined} />);

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "review_mode" }), "whole_diff");
    await userEvent.click(screen.getByRole("button", { name: "Report reviewed" }));

    expect(reported).toEqual([{ outcome: "reviewed", produced: { review_mode: "whole_diff" }, files: {} }]);
  });

  it("reports changes_requested with its reason when Enter is pressed in review_feedback", async () => {
    const reported: unknown[] = [];
    render(<AnswerFormWithAnswer actions={reviewActions} report={(report) => void reported.push(report)} sendEvent={() => undefined} listFolder={undefined} />);

    await userEvent.click(screen.getByRole("radio", { name: "changes_requested" }));
    await userEvent.type(screen.getByRole("textbox", { name: "review_feedback" }), "Cut the intro{Enter}");

    expect(reported).toEqual([{ outcome: "changes_requested", produced: { review_feedback: "Cut the intro" }, files: {} }]);
  });

  it("reports superseded once when the button is clicked twice while the first report is pending", async () => {
    const actions: StandInAction[] = [{ kind: "report", outcome: "superseded", fields: [], others: [] }];
    const reported: unknown[] = [];

    const pending = (report: unknown) => { reported.push(report);

 return new Promise<undefined>(() => undefined); };

    render(<AnswerFormWithAnswer actions={actions} report={pending} sendEvent={() => undefined} listFolder={undefined} />);

    await userEvent.click(screen.getByRole("button", { name: "Report superseded" }));
    await userEvent.click(screen.getByRole("button", { name: "Report superseded" }));

    expect(reported).toEqual([{ outcome: "superseded", produced: {}, files: {} }]);
  });

  it("reports superseded again when the button is clicked after the first report was refused", async () => {
    const actions: StandInAction[] = [{ kind: "report", outcome: "superseded", fields: [], others: [] }];
    const reported: unknown[] = [];
    let refuse: (refusal: undefined) => void = () => undefined;
    const refusal = new Promise<undefined>((resolve) => { refuse = resolve; });

    const refused = (report: unknown) => { reported.push(report);

 return refusal; };

    render(<AnswerFormWithAnswer actions={actions} report={refused} sendEvent={() => undefined} listFolder={undefined} />);
    await userEvent.click(screen.getByRole("button", { name: "Report superseded" }));
    await act(async () => refuse(undefined));

    await userEvent.click(screen.getByRole("button", { name: "Report superseded" }));

    expect(reported).toHaveLength(2);
  });

  it("reports the superseded outcome with empty produced and files when superseded has no fields", async () => {
    const actions: StandInAction[] = [{ kind: "report", outcome: "superseded", fields: [], others: [] }];
    const reported: unknown[] = [];
    render(<AnswerFormWithAnswer actions={actions} report={(report) => void reported.push(report)} sendEvent={() => undefined} listFolder={undefined} />);

    await userEvent.click(screen.getByRole("button", { name: "Report superseded" }));

    expect(reported).toEqual([{ outcome: "superseded", produced: {}, files: {} }]);
  });

  it("sends station_run.dispatch with its payload when the event action's button is clicked", async () => {
    const payload = { change: "42" };
    const actions: StandInAction[] = [{ kind: "event", outcome: "dispatch", event: "station_run.dispatch", payload }];
    const sent: unknown[] = [];
    render(<AnswerFormWithAnswer actions={actions} report={() => undefined} sendEvent={(event, body) => void sent.push({ event, body })} listFolder={undefined} />);

    await userEvent.click(screen.getByRole("button", { name: "Send station_run.dispatch" }));

    expect(sent).toEqual([{ event: "station_run.dispatch", body: payload }]);
  });

  it("sends station_run.dispatch once when the button is clicked twice while the first send is pending", async () => {
    const actions: StandInAction[] = [{ kind: "event", outcome: "dispatch", event: "station_run.dispatch", payload: { change: "42" } }];
    const sent: unknown[] = [];

    const pending = (event: string, body: unknown) => { sent.push({ event, body });

 return new Promise<undefined>(() => undefined); };

    render(<AnswerFormWithAnswer actions={actions} report={() => undefined} sendEvent={pending} listFolder={undefined} />);

    await userEvent.click(screen.getByRole("button", { name: "Send station_run.dispatch" }));
    await userEvent.click(screen.getByRole("button", { name: "Send station_run.dispatch" }));

    expect(sent).toEqual([{ event: "station_run.dispatch", body: { change: "42" } }]);
  });

  it("keeps changes_requested chosen when re-rendered with fresh copies of the same actions", async () => {
    const props = { report: () => undefined, sendEvent: () => undefined, listFolder: undefined };
    const { rerender } = render(<AnswerFormWithAnswer actions={reviewActions} {...props} />);
    await userEvent.click(screen.getByRole("radio", { name: "changes_requested" }));

    rerender(<AnswerFormWithAnswer actions={structuredClone(reviewActions)} {...props} />);

    expect((screen.getByRole("radio", { name: "changes_requested" }) as HTMLInputElement).checked).toBe(true);
  });
});

describe("AnswerForm without was", () => {
  it("shows no edited mark on a waiting visit's form after review_feedback is typed and another outcome is chosen", async () => {
    render(<AnswerFormWithAnswer actions={reviewActions} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);
    await userEvent.click(screen.getByRole("radio", { name: "changes_requested" }));
    await userEvent.type(screen.getByRole("textbox", { name: "review_feedback" }), "Shorter.");

    await userEvent.click(screen.getByRole("radio", { name: "reviewed" }));

    expect(screen.queryAllByText("edited")).toEqual([]);
  });
});

describe("AnswerForm without sendEvent", () => {
  it("shows no refusal when the build.failed event action is submitted", async () => {
    const actions: StandInAction[] = [{ kind: "event", outcome: "failed", event: "build.failed", payload: {} }];
    render(<AnswerFormWithAnswer actions={actions} report={() => undefined} listFolder={undefined} />);

    await userEvent.click(screen.getByRole("button", { name: "Send build.failed" }));

    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("AnswerForm file output", () => {
  const draft: ReportField = { name: "draft", kind: "file", required: false, description: "The draft text." };
  const draftActions: StandInAction[] = [{ kind: "report", outcome: "written", fields: [draft], others: [] }];
  const renderDraftForm = (reported: unknown[] = []) =>
    render(<AnswerFormWithAnswer actions={draftActions} report={(report) => void reported.push(report)} sendEvent={() => undefined} listFolder={undefined} />);
  const giveItAs = () => screen.getByRole("radiogroup", { name: "draft: give it as" });

  it("names the outcome group Outcome", () => {
    renderDraftForm();

    expect(screen.queryByRole("radiogroup", { name: "Outcome" })).not.toBeNull();
  });

  it("starts draft's switch on File on disk, with the draft path and no paste textbox", () => {
    renderDraftForm();

    expect({
      onDisk: within(giveItAs()).queryByRole("radio", { name: "File on disk", checked: true }) !== null,
      path: screen.queryByRole("textbox", { name: "draft path" }) !== null,
      paste: screen.queryByRole("textbox", { name: "draft" }) !== null,
    }).toEqual({ onDisk: true, path: true, paste: false });
  });

  it("shows the paste textbox draft and no draft path when Paste text is chosen", async () => {
    renderDraftForm();

    await userEvent.click(within(giveItAs()).getByRole("radio", { name: "Paste text" }));

    expect({
      path: screen.queryByRole("textbox", { name: "draft path" }) !== null,
      browse: screen.queryByRole("button", { name: "Browse for draft" }) !== null,
      paste: screen.queryByRole("textbox", { name: "draft" }) !== null,
    }).toEqual({ path: false, browse: false, paste: true });
  });

  it("reports only the pasted text of draft when Paste text is chosen after a path was typed", async () => {
    const reported: unknown[] = [];
    renderDraftForm(reported);
    await userEvent.type(screen.getByRole("textbox", { name: "draft path" }), "/tmp/draft.md");

    await userEvent.click(within(giveItAs()).getByRole("radio", { name: "Paste text" }));
    await userEvent.type(screen.getByRole("textbox", { name: "draft" }), "A pasted draft.");
    await userEvent.click(screen.getByRole("button", { name: "Report written" }));

    expect(reported).toEqual([{ outcome: "written", produced: {}, files: { draft: { pasted: "A pasted draft." } } }]);
  });

  it("reports only the path of draft when File on disk is chosen after text was pasted", async () => {
    const reported: unknown[] = [];
    renderDraftForm(reported);
    await userEvent.click(within(giveItAs()).getByRole("radio", { name: "Paste text" }));
    await userEvent.type(screen.getByRole("textbox", { name: "draft" }), "A pasted draft.");

    await userEvent.click(within(giveItAs()).getByRole("radio", { name: "File on disk" }));
    await userEvent.type(screen.getByRole("textbox", { name: "draft path" }), "/tmp/draft.md");
    await userEvent.click(screen.getByRole("button", { name: "Report written" }));

    expect(reported).toEqual([{ outcome: "written", produced: {}, files: { draft: { picked: "/tmp/draft.md" } } }]);
  });

  it("chooses changes_requested when its description is clicked", async () => {
    const actions: StandInAction[] = [
      { kind: "report", outcome: "reviewed", fields: [], others: [] },
      { kind: "report", outcome: "changes_requested", description: "Say what to change.", fields: [], others: [] },
    ];
    render(<AnswerFormWithAnswer actions={actions} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);

    await userEvent.click(screen.getByText("Say what to change."));

    expect(screen.queryByRole("radio", { name: "changes_requested", checked: true })).not.toBeNull();
  });

  it("reports only the path of draft when written is chosen after the form opened on skipped, which has no files", async () => {
    const reported: unknown[] = [];
    const actions: StandInAction[] = [
      { kind: "report", outcome: "skipped", fields: [], others: [] },
      { kind: "report", outcome: "written", fields: [draft], others: [] },
    ];
    render(<AnswerFormWithAnswer actions={actions} report={(report) => void reported.push(report)} sendEvent={() => undefined} listFolder={undefined} />);

    await userEvent.click(screen.getByRole("radio", { name: "written" }));
    await userEvent.type(screen.getByRole("textbox", { name: "draft path" }), "/tmp/draft.md");
    await userEvent.click(screen.getByRole("button", { name: "Report written" }));

    expect(reported).toEqual([{ outcome: "written", produced: {}, files: { draft: { picked: "/tmp/draft.md" } } }]);
  });

  it("describes the draft: give it as switch with draft's description", () => {
    renderDraftForm();

    expect(screen.queryByRole("radiogroup", { name: "draft: give it as", description: "The draft text." })).not.toBeNull();
  });

  it("refuses with draft is required when the required draft's only text is on the hidden Paste text side", async () => {
    const reported: unknown[] = [];
    const requiredDraftActions: StandInAction[] = [{ kind: "report", outcome: "written", fields: [{ ...draft, required: true }], others: [] }];
    render(<AnswerFormWithAnswer actions={requiredDraftActions} report={(report) => void reported.push(report)} sendEvent={() => undefined} listFolder={undefined} />);
    await userEvent.click(within(giveItAs()).getByRole("radio", { name: "Paste text" }));
    await userEvent.type(screen.getByRole("textbox", { name: "draft" }), "A pasted draft.");

    await userEvent.click(within(giveItAs()).getByRole("radio", { name: "File on disk" }));
    await userEvent.click(screen.getByRole("button", { name: "Report written" }));

    expect({ alert: screen.queryByRole("alert")?.textContent, reported }).toEqual({ alert: "draft is required", reported: [] });
  });

  it("shows draft's description once, above the switch", () => {
    const { container } = renderDraftForm();

    const occurrences = screen.getAllByText("The draft text.");
    expect({
      count: occurrences.length,
      aboveSwitch: Boolean(occurrences[0].compareDocumentPosition(giveItAs()) & Node.DOCUMENT_POSITION_FOLLOWING),
      inForm: container.contains(occurrences[0]),
    }).toEqual({ count: 1, aboveSwitch: true, inForm: true });
  });
});

describe("AnswerForm other outputs", () => {
  const docsChanged: ReportField = { name: "docs_changed", kind: "value", required: false, enum: ["yes", "no"] };
  const notes: ReportField = { name: "notes", kind: "file", required: false };
  const othersLabel = "Not read by the next station";
  const actionsWithOthers = (others: ReportField[]): StandInAction[] => [{ kind: "report", outcome: "shipped", fields: [], others }];
  const renderOthers = (others: ReportField[], reported: unknown[] = []) =>
    render(<AnswerFormWithAnswer actions={actionsWithOthers(others)} report={(report) => void reported.push(report)} sendEvent={() => undefined} listFolder={undefined} />);

  it("shows no group named Not read by the next station when the report has no others", () => {
    renderOthers([]);

    expect(screen.queryByRole("group", { name: othersLabel })).toBeNull();
  });

  it("shows the docs_changed combobox in the group Not read by the next station when docs_changed is an other output", () => {
    renderOthers([docsChanged]);

    const group = screen.getByRole("group", { name: othersLabel });

    expect(within(group).queryByRole("combobox", { name: "docs_changed" })).not.toBeNull();
  });

  it("reports docs_changed yes when yes is picked in the others group", async () => {
    const reported: unknown[] = [];
    renderOthers([docsChanged], reported);

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "docs_changed" }), "yes");
    await userEvent.click(screen.getByRole("button", { name: "Report shipped" }));

    expect(reported).toEqual([{ outcome: "shipped", produced: { docs_changed: "yes" }, files: {} }]);
  });

  it("reports the pasted text of the other file notes under files when Paste text is chosen", async () => {
    const reported: unknown[] = [];
    renderOthers([notes], reported);

    await userEvent.click(within(screen.getByRole("radiogroup", { name: "notes: give it as" })).getByRole("radio", { name: "Paste text" }));
    await userEvent.type(screen.getByRole("textbox", { name: "notes" }), "Release notes.");
    await userEvent.click(screen.getByRole("button", { name: "Report shipped" }));

    expect(reported).toEqual([{ outcome: "shipped", produced: {}, files: { notes: { pasted: "Release notes." } } }]);
  });

  it("puts the group Not read by the next station after the review_mode combobox, which it does not contain", () => {
    render(<AnswerFormWithAnswer actions={[{ kind: "report", outcome: "shipped", fields: [reviewMode], others: [docsChanged] }]} report={() => undefined} sendEvent={() => undefined} listFolder={undefined} />);
    const group = screen.getByRole("group", { name: othersLabel });
    const mode = screen.getByRole("combobox", { name: "review_mode" });

    expect({
      containsMode: group.contains(mode),
      isAfterMode: Boolean(mode.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING),
    }).toEqual({ containsMode: false, isAfterMode: true });
  });
});
