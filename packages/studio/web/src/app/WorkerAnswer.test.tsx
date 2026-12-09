// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import WorkerAnswer from "./WorkerAnswer";
import { useAnswer, type InitialAnswer } from "./use-answer";
import type { StandInAction } from "./stand-in-report";
import type { FloorAnswer } from "@/socket/studio-connection";

const floorUrl = "http://127.0.0.1:4100";
const reviewMode = { name: "review_mode", kind: "value" as const, required: true, enum: ["links_only", "whole_diff"] };
const actions: StandInAction[] = [{ kind: "report", outcome: "reviewed", fields: [reviewMode], others: [] }];

const evidenceFile: StandInAction[] = [{ kind: "report", outcome: "reviewed", fields: [{ name: "evidence", kind: "file", required: true }], others: [] }];

const controls = {
  floorConnection: () => Promise.resolve({ url: floorUrl, token: "secret", envPath: "/w/.floor-studio/floor.env" }),
  reopened: () => () => undefined,
  storeBlob: () => Promise.resolve({ hash: "sha256-0" }),
  postToFloor: () => Promise.resolve({ status: 200, body: "" }),
};

function WorkerAnswerWithAnswer({ initial, ...props }: Omit<ComponentProps<typeof WorkerAnswer>, "answer"> & { initial?: InitialAnswer }) {
  return <WorkerAnswer {...props} answer={useAnswer(props.actions, initial)} />;
}

const renderTab = () => render(<WorkerAnswerWithAnswer controls={controls} floorVisitId="visit-1" actions={actions} nodeId="build" stationId="builder" />);
const editor = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Event JSON" });

function deferred<Value>() {
  let resolve: (value: Value) => void = () => undefined;
  const promise = new Promise<Value>((done) => { resolve = done; });

  return { promise, resolve };
}

const brokenJson = '{ "name": ';

describe("WorkerAnswer", () => {
  it("styles Send as the worker quiet, leaving the form's Report the one primary button", () => {
    renderTab();

    expect(screen.getByRole("button", { name: "Send as the worker" }).hasAttribute("data-quiet")).toBe(true);
  });

  it("turns Send as the worker off when there is no floor to send to", () => {
    render(<WorkerAnswerWithAnswer controls={undefined} floorVisitId="visit-1" actions={actions} nodeId="build" stationId="builder" />);

    expect(screen.getByRole("button", { name: "Send as the worker" }).hasAttribute("disabled")).toBe(true);
  });

  it("turns Send as the worker off when the event JSON does not parse", () => {
    renderTab();

    fireEvent.change(editor(), { target: { value: brokenJson } });

    expect(screen.getByRole("button", { name: "Send as the worker" }).hasAttribute("disabled")).toBe(true);
  });

  it("turns Send as the worker off when the event reports shipped, an outcome the actions do not declare", () => {
    render(<WorkerAnswerWithAnswer controls={controls} floorVisitId="visit-1" actions={actions} nodeId="build" stationId="builder" />);
    const shipped = JSON.stringify({ name: "station_run.reported", payload: { visitId: "visit-1", worker: "studio", report: { outcome: "shipped", produced: {} } } });

    fireEvent.change(editor(), { target: { value: shipped } });

    expect(screen.getByRole("button", { name: "Send as the worker" }).hasAttribute("disabled")).toBe(true);
  });

  it("names the JSON error under the editor when the event JSON does not parse", () => {
    renderTab();

    fireEvent.change(editor(), { target: { value: brokenJson } });

    expect(screen.getByRole("status").textContent).toMatch(/^Not JSON: .+/);
  });

  it("names the floor's refusal under the editor when the event reports shipped, an outcome the actions do not declare", () => {
    render(<WorkerAnswerWithAnswer controls={controls} floorVisitId="visit-1" actions={actions} nodeId="build" stationId="builder" />);
    const shipped = JSON.stringify({ name: "station_run.reported", payload: { visitId: "visit-1", worker: "studio", report: { outcome: "shipped", produced: {} } } });

    fireEvent.change(editor(), { target: { value: shipped } });

    expect(screen.getByRole("status").textContent).toBe("build cannot report shipped: its station builder has the outcomes reviewed");
  });

  it("copies a curl command posting the event JSON with the service token", async () => {
    const user = userEvent.setup();
    renderTab();

    await user.click(screen.getByRole("button", { name: "Copy as curl" }));

    const expected = `curl -X POST '${floorUrl}/events' -H 'Content-Type: application/json' -H "Authorization: Bearer $FLOOR_SERVICE_TOKEN" --data-binary @- <<'EOF'\n${editor().value}\nEOF`;
    expect(await navigator.clipboard.readText()).toBe(expected);
  });

  it("starts the event JSON empty when the visit offers only event actions", () => {
    const eventActions: StandInAction[] = [{ kind: "event", outcome: "approved", event: "review.answered", payload: {} }];

    render(<WorkerAnswerWithAnswer controls={controls} floorVisitId="visit-1" actions={eventActions} nodeId="build" stationId="builder" />);

    expect(editor().value).toBe("");
  });

  it("puts the form's event back when Reset to the fields is clicked", async () => {
    renderTab();
    const example = editor().value;
    fireEvent.change(editor(), { target: { value: "something else" } });

    await userEvent.click(screen.getByRole("button", { name: "Reset to the fields" }));

    expect(editor().value).toBe(example);
  });

  it("shows <blob hash of evidence>, says evidence: reading the file and turns Send as the worker off while the picked file is being stored", async () => {
    const storing = { ...controls, storeBlob: () => new Promise<{ hash: string }>(() => undefined) };
    render(<WorkerAnswerWithAnswer controls={storing} floorVisitId="visit-1" actions={evidenceFile} nodeId="build" stationId="builder" initial={{ outcome: "reviewed", entered: {}, picked: { evidence: "/work/evidence.json" } }} />);

    await waitFor(() => expect({
      evidence: JSON.parse(editor().value).payload.report.produced.evidence,
      status: screen.queryByRole("status")?.textContent,
      sendDisabled: screen.getByRole("button", { name: "Send as the worker" }).hasAttribute("disabled"),
    }).toEqual({ evidence: "<blob hash of evidence>", status: "evidence: reading the file", sendDisabled: true }));
  });

  it("keeps notes' hash sha256-notes when evidence's hash arrives after the outcome changed to skipped", async () => {
    const evidenceHash = deferred<{ hash: string }>();
    const notesHash = deferred<{ hash: string }>();
    const hashOf = (source: { path: string } | { text: string }) => ("path" in source && source.path === "/work/evidence.json" ? evidenceHash.promise : notesHash.promise);
    const twoOutcomes: StandInAction[] = [...evidenceFile, { kind: "report", outcome: "skipped", fields: [{ name: "notes", kind: "file", required: true }], others: [] }];
    render(<WorkerAnswerWithAnswer controls={{ ...controls, storeBlob: hashOf }} floorVisitId="visit-1" actions={twoOutcomes} nodeId="build" stationId="builder" initial={{ outcome: "reviewed", entered: {}, picked: { evidence: "/work/evidence.json", notes: "/work/notes.md" } }} />);
    fireEvent.change(editor(), { target: { value: JSON.stringify({ name: "station_run.reported", payload: { visitId: "visit-1", worker: "studio", report: { outcome: "skipped", produced: {} } } }) } });
    await userEvent.click(screen.getByRole("button", { name: "Reset to the fields" }));
    await act(async () => { notesHash.resolve({ hash: "sha256-notes" }); await notesHash.promise; });
    await act(async () => { evidenceHash.resolve({ hash: "sha256-evidence" }); await evidenceHash.promise; });

    expect({ report: JSON.parse(editor().value).payload.report, status: screen.queryByRole("status") }).toEqual({ report: { outcome: "skipped", produced: { notes: "sha256-notes" } }, status: null });
  });

  it("shows the studio's refusal when Send as the worker is refused", async () => {
    const refusing = { ...controls, postToFloor: () => Promise.reject(new Error("the floor is not running")) };
    render(<WorkerAnswerWithAnswer controls={refusing} floorVisitId="visit-1" actions={actions} nodeId="build" stationId="builder" />);

    await userEvent.click(screen.getByRole("button", { name: "Send as the worker" }));

    expect((await screen.findByRole("alert")).textContent).toBe("the floor is not running");
  });

  it("shows the store's refusal and posts nothing when Send as the worker cannot store the pasted evidence", async () => {
    const posted: string[] = [];
    const refusing = { ...controls, storeBlob: () => Promise.reject(new Error("the floor is not running")), postToFloor: (body: string) => {
      posted.push(body);

      return Promise.resolve({ status: 200, body: "" });
    } };
    render(<WorkerAnswerWithAnswer controls={refusing} floorVisitId="visit-1" actions={evidenceFile} nodeId="build" stationId="builder" initial={{ outcome: "reviewed", entered: { evidence: '{"passed": 3}' }, picked: {} }} />);
    const send = screen.getByRole("button", { name: "Send as the worker" });
    await waitFor(() => {
      if (send.hasAttribute("disabled")) throw new Error("Send as the worker is not enabled yet");
    });

    await userEvent.click(send);

    expect({ alert: (await screen.findByRole("alert")).textContent, posted }).toEqual({ alert: "the floor is not running", posted: [] });
  });

  it("shows the editor without worker steps and with Copy as curl off when there are no controls", () => {
    render(<WorkerAnswerWithAnswer controls={undefined} floorVisitId="visit-1" actions={actions} nodeId="build" stationId="builder" />);

    expect({ steps: screen.queryByRole("list", { name: "Worker steps" }), copyOff: screen.getByRole("button", { name: "Copy as curl" }).hasAttribute("disabled") }).toEqual({ steps: null, copyOff: true });
  });

  it("keeps Copy as curl off when the floor connection is refused", async () => {
    const refused = { ...controls, floorConnection: () => Promise.reject(new Error("no floor")) };
    render(<WorkerAnswerWithAnswer controls={refused} floorVisitId="visit-1" actions={actions} nodeId="build" stationId="builder" />);
    await act(() => Promise.resolve());

    expect(screen.getByRole("button", { name: "Copy as curl" }).hasAttribute("disabled")).toBe(true);
  });

  it("clears the floor's 400 alert when a later Send is answered 201", async () => {
    const answers: FloorAnswer[] = [{ status: 400, body: '{"detail":"bad report"}' }, { status: 201, body: "" }];
    const queued = { ...controls, postToFloor: () => Promise.resolve(answers.shift() ?? { status: 500, body: "" }) };
    render(<WorkerAnswerWithAnswer controls={queued} floorVisitId="visit-1" actions={actions} nodeId="build" stationId="builder" />);
    const send = screen.getByRole("button", { name: "Send as the worker" });
    await userEvent.click(send);
    await screen.findByRole("alert");

    await userEvent.click(send);

    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("posts the event once when Send as the worker is clicked twice while the first post is pending", async () => {
    const posted: string[] = [];
    const pending = { ...controls, postToFloor: (body: string) => { posted.push(body);

 return new Promise<FloorAnswer>(() => undefined); } };
    render(<WorkerAnswerWithAnswer controls={pending} floorVisitId="visit-1" actions={actions} nodeId="build" stationId="builder" />);
    const send = screen.getByRole("button", { name: "Send as the worker" });

    await userEvent.click(send);
    await userEvent.click(send);

    expect(posted).toHaveLength(1);
  });

  it("stores the pasted text Release notes. of the other file notes when Send as the worker is clicked", async () => {
    const stored: Array<{ path: string } | { text: string }> = [];
    const recording = { ...controls, storeBlob: (source: { path: string } | { text: string }) => {
      stored.push(source);

      return Promise.resolve({ hash: "sha256-notes" });
    } };
    const notesOther: StandInAction[] = [{ kind: "report", outcome: "shipped", fields: [], others: [{ name: "notes", kind: "file", required: false }] }];
    render(<WorkerAnswerWithAnswer controls={recording} floorVisitId="visit-1" actions={notesOther} nodeId="build" stationId="builder" initial={{ outcome: "shipped", entered: { notes: "Release notes." }, picked: {} }} />);
    const send = screen.getByRole("button", { name: "Send as the worker" });
    await waitFor(() => {
      if (send.hasAttribute("disabled")) throw new Error("Send as the worker is not enabled yet");
    });

    await userEvent.click(send);

    expect(stored).toContainEqual({ text: "Release notes." });
  });
});
