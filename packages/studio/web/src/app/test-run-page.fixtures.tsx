import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { screen, waitFor, within } from "@testing-library/react";
import { expect } from "vitest";
import { StudioConnection, type TestChangedFrame } from "../socket/studio-connection";
import userEvent from "@testing-library/user-event";
import { REVIEW_LOOP_COLLECTION } from "../../../src/backend/test-run.fixtures";
import { collectionOnDisk, fakeClaudeScratch } from "../../../src/backend/studio.fixtures";
import { floorOf, openPage, type OpenedPage } from "./app-page.fixtures";

export async function openStartScreen(
  runEnv?: Record<string, string>,
  openFolder?: (path: string) => void,
  collection: readonly CollectionFile[] = REVIEW_LOOP_COLLECTION,
  socketOf?: (studio: OpenedPage["studio"]) => string,
): Promise<OpenedPage> {
  return openPage([...collection], { hash: "&line=review-loop&test=new", runEnv, openFolder, socketOf });
}

export async function startReviewLoop(workspace: string, permission?: string, topic = "tides"): Promise<void> {
  if (permission) await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Permission" }), permission);
  await userEvent.type(await screen.findByRole("textbox", { name: "topic" }), topic);
  await userEvent.type(await screen.findByRole("textbox", { name: "Workspace folder" }), workspace);
  await userEvent.click(await screen.findByRole("button", { name: "Start" }));
}

export async function findWaitingReview(): Promise<HTMLElement> {
  return screen.findByRole("row", { name: /002-review-1.*waiting/ });
}

// The page selects the waiting visit in an effect that writes the address; a test that rewrites the address must wait for its Inspector, or that write lands after the reload and brings the run back.
export async function findSelectedWaitingReview(): Promise<HTMLElement> {
  await findWaitingReview();

  return screen.findByRole("complementary", { name: "Visit 2, review" });
}

/** The panel of the Inspector's top-level tab, selecting the tab first when it is not selected. */
export async function inspectorTab(inspector: HTMLElement, name: "What went in" | "Prompt" | "Transcript" | "What came out"):Promise<HTMLElement> {
  const tab = within(inspector).getByRole("tab", { name });
  if (tab.getAttribute("aria-selected") !== "true") await userEvent.click(tab);

  return within(inspector).getByRole("tabpanel", { name });
}

export async function chooseAnswerInInspector(outcome: string, fields: Record<string, string> = {}, inspectorName = "Visit 2, review"): Promise<HTMLElement> {
  const inspector = await screen.findByRole("complementary", { name: inspectorName });
  const cameOut = await inspectorTab(inspector, "What came out");
  await userEvent.click(await within(cameOut).findByRole("radio", { name: outcome }));

  for (const [key, text] of Object.entries(fields)) {
    const pasted = key.startsWith("paste:");
    const name = pasted ? key.slice("paste:".length) : key;
    if (pasted) await userEvent.click(await within(within(cameOut).getByRole("radiogroup", { name: `${name}: give it as` })).findByRole("radio", { name: "Paste text" }));
    await userEvent.type(await within(cameOut).findByRole("textbox", { name }), text);
  }

  return within(cameOut).getByRole("button", { name: /^(Report|Send) (?!as the worker)/ });
}

export async function answerInInspector(outcome: string, fields: Record<string, string> = {}, inspectorName = "Visit 2, review"): Promise<void> {
  await userEvent.click(await chooseAnswerInInspector(outcome, fields, inspectorName));
}

export async function openVisitInspector(visitId: string, inspectorName: string): Promise<void> {
  const row = await screen.findByRole("row", { name: new RegExp(`^${visitId}`) });
  await userEvent.click(within(row).getByText(visitId));
  await screen.findByRole("complementary", { name: inspectorName });
}

export function cellsOf(row: HTMLElement): string[] {
  return within(row)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);
}

export interface BagRow {
  name: string;
  kind: string;
  value: string;
  by: string;
}

export function bagRowsOf(table: HTMLElement): BagRow[] {
  return within(table)
    .getAllByRole("row")
    .filter((row) => within(row).queryAllByRole("cell").length > 0)
    .map((row) => {
      const [name, kind, value, by] = cellsOf(row);

      return { name, kind, value, by };
    });
}

export function marksOfCard(nodeId: string): Record<string, string | null | undefined> {
  const card = document.querySelector(`[data-node="${nodeId}"]`);

  return {
    visited: card?.getAttribute("data-visited"),
    outcome: card?.getAttribute("data-outcome"),
    waiting: card?.getAttribute("data-waiting"),
  };
}

export async function alertGone(): Promise<null> {
  return waitFor(() => (screen.queryByRole("alert") === null ? null : Promise.reject(new Error("the alert is still shown"))));
}

export async function openedFolders(opened: string[]): Promise<string[]> {
  return waitFor(() => (opened.length > 0 ? opened : Promise.reject(new Error("nothing opened yet"))));
}

export async function secondClientOf(studio: OpenedPage["studio"]): Promise<{ connection: StudioConnection; frames: TestChangedFrame[] }> {
  const connection = new StudioConnection({ socket: studio.url, token: studio.token });
  const frames: TestChangedFrame[] = [];

  connection.onTestChanged((frame) => frames.push(frame));
  connection.start();
  await waitFor(() => {
    const { status } = connection.snapshot().connection;
    expect(status).toBe("open");
  });

  return { connection, frames };
}

/** The floor's id of the visit a run shows under a label such as 002-review-1, which a second client must name to report on it. */
export async function visitIdOf(connection: StudioConnection, run: string, label: string): Promise<string> {
  const { visits } = await connection.readTest(run);
  const visit = visits.find((entry) => entry.label === label);
  if (!visit) throw new Error(`run ${run} has no visit labelled ${label}`);

  return visit.id;
}

export async function untilFrame(frames: TestChangedFrame[], run: string, status: string): Promise<void> {
  await waitFor(() => expect(frames.some((frame) => frame.run === run && frame.state.status === status)).toBe(true), { timeout: 10_000 });
}

const PAGE_CATCHES_UP_MS = 200;

// The page shows no sign of having received another run's frames; the pause can only let a broken filter pass, never fail a correct one.
export async function pageCatchesUp(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, PAGE_CATCHES_UP_MS));
}

export async function withScratchWorkspace(
  script: string,
  body: (workspace: string, opened: string[], studio: OpenedPage["studio"]) => Promise<void>,
  collection: readonly CollectionFile[] = REVIEW_LOOP_COLLECTION,
  socketOf?: (studio: OpenedPage["studio"]) => string,
): Promise<void> {
  const { scratch, runEnv } = fakeClaudeScratch("floor-test-page-", script);

  try {
    const workspace = join(scratch, "workspace");
    mkdirSync(workspace);
    const opened: string[] = [];
    const { studio } = await openStartScreen(runEnv, (path) => opened.push(path), collection, socketOf);
    await body(workspace, opened, studio);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// The refusal names the floor's visit id, not its label.
export const REPLAY_REFUSAL = /the line on disk no longer sends \S+'s success to review/;

/** The text of a file in a run's bag, read back from the embedded floor's blobs. */
export async function bagFileOf(studio: OpenedPage["studio"], runId: string, name: string): Promise<string> {
  const floor = floorOf(studio);
  const found = await floor.runs.get(runId);
  const file = found?.bag[name];
  const stored = await floor.blobs.get(file?.ref ?? "");

  return new TextDecoder().decode(stored?.bytes);
}

export async function withRefusedReplay(
  script: string,
  body: (studio: OpenedPage["studio"]) => Promise<void>,
  socketOf?: (studio: OpenedPage["studio"]) => string,
): Promise<void> {
  const { scratch, runEnv } = fakeClaudeScratch("floor-test-page-", script);
  const dir = collectionOnDisk(REVIEW_LOOP_COLLECTION);
  const workspace = join(scratch, "workspace");
  mkdirSync(workspace);

  try {
    const { studio } = await openPage([], { dir, hash: "&line=review-loop&test=new", runEnv, socketOf });
    await finishReviewLoop(workspace);
    const lineFile = join(dir, "review-loop", "assembly-line.yaml");
    writeFileSync(lineFile, readFileSync(lineFile, "utf8").replace("to: review\n      on: success", "to: abandoned\n      on: success"));
    const inspector = await openReviewInspector();
    await userEvent.click(within(inspector).getByRole("button", { name: "Run again from here" }));
    await body(studio);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export async function withScratchFolder(body: (scratch: string) => Promise<void>): Promise<void> {
  const scratch = mkdtempSync(join(tmpdir(), "floor-folder-picker-"));

  try {
    await body(scratch);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export function addressKey(key: string): string | null {
  return new URLSearchParams(window.location.hash.replace(/^#/, "")).get(key);
}

export async function finishReviewLoop(workspace: string): Promise<void> {
  await startReviewLoop(workspace);
  await findWaitingReview();
  await answerInInspector("approved");
  await screen.findByText("finished");
}

export async function openReviewInspector(): Promise<HTMLElement> {
  await openVisitInspector("002-review-1", "Visit 2, review");

  return screen.findByRole("complementary", { name: "Visit 2, review" });
}

export async function findRunHeader(): Promise<HTMLElement> {
  const header = (await screen.findByRole("heading", { name: "review-loop test run" })).closest("header");
  if (!header) throw new Error("the run title has no header around it");

  return header;
}

/** The text of the option a select shows as chosen. */
export function chosenOptionOf(select: HTMLElement): string | null {
  const chosen = within(select).getByRole("option", { selected: true });

  return chosen.textContent;
}
