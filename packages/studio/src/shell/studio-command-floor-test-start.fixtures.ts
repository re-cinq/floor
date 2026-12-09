import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFloorClient, serviceToken } from "@re-cinq/floor-client";
import { expect, vi } from "vitest";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import type { TestRunState } from "../test-run/test-run-state.js";
import { call } from "../backend/embedded-floor.fixtures.js";
import { collectionOnDisk, openClient, type Client } from "../backend/studio.fixtures.js";
import { DIGEST_SERVICE_COLLECTION, GREET_COLLECTION, NOTES_SERVICE_COLLECTION, SERVICE_LINE_COLLECTION, withTicketArg } from "../backend/test-run.fixtures.js";
import { recordingClient } from "./studio-command.fixtures.js";
import { printedFloor, startedEmbedded } from "./studio-command-embedded-floor.fixtures.js";

const REQUEST_TIMEOUT_MS = 5000;
const EVERY_RUN = "?since=1970-01-01T00:00:00.000Z";

export const emptyWorkspace = (): string => mkdtempSync(join(tmpdir(), "floor-studio-workspace-"));

export const foldersIn = (workspace: string): string[] => readdirSync(workspace);

const withDigestEnum = (text: string): string =>
  text.replace("      - name: digest\n        kind: value\n  publisher:", "      - name: digest\n        kind: value\n        enum: [abc, def]\n  publisher:");

export const KEYED_SERVICE_COLLECTION: readonly CollectionFile[] = SERVICE_LINE_COLLECTION.map((file) => ({
  ...file,
  text: withTicketArg(file.text),
}));

export const KEYED_NOTES_COLLECTION: readonly CollectionFile[] = NOTES_SERVICE_COLLECTION.map((file) => ({ ...file, text: withTicketArg(file.text) }));

export const KEYED_ENUM_DIGEST_COLLECTION: readonly CollectionFile[] = DIGEST_SERVICE_COLLECTION.map((file) => ({
  ...file,
  text: withDigestEnum(withTicketArg(file.text)),
}));

const withNameAsSubject = (text: string): string => text.replace("    name:\n      kind: value\n", "    name:\n      kind: value\n      subject: true\n");

/** The keyed service line beside the line greet, which takes the required value arg name, its subject, at start. */
export const KEYED_GREET_COLLECTION: readonly CollectionFile[] = GREET_COLLECTION.map((file) => (file.path.startsWith("service-line/") ? { ...file, text: withTicketArg(file.text) } : { ...file, text: withNameAsSubject(file.text) }));

export const TICKET_NEEDING_COLLECTION: readonly CollectionFile[] = KEYED_SERVICE_COLLECTION.map((file) => ({
  ...file,
  text: file.text.replace("    needs: []\n", "    needs:\n      - name: ticket\n        kind: value\n"),
}));

/** The keyed service line whose builder is asked twice before the run is done. */
export const TWO_STEP_COLLECTION: readonly CollectionFile[] = KEYED_SERVICE_COLLECTION.map((file) => ({ ...file, text: withSecondStep(file.text) }));

function withSecondStep(line: string): string {
  const withNode = line.replace("    - id: done\n", "    - id: again\n      station: builder\n    - id: done\n");

  return withNode.replace("      to: done\n      on: success\n", "      to: again\n      on: success\n    - from: again\n      to: done\n      on: success\n    - from: again\n      to: stopped\n      on: failed\n");
}

export async function embeddedPage(files: readonly CollectionFile[] = KEYED_SERVICE_COLLECTION) {
  return pageOf(await startedEmbedded(collectionOnDisk(files)));
}

async function pageOf(started: Awaited<ReturnType<typeof startedEmbedded>>) {
  const { fragment, origin } = started;
  const client = recordingClient(await openClient(fragment.get("socket") ?? "", { token: fragment.get("token") ?? "", origin }));

  await client.next();

  return { ...started, client, floor: printedFloor(started.dir) };
}

/** The studio closed, which writes the floor's snapshot, and started again on the same collection and floor state folder. */
export async function restartedPage(previous: Pick<Awaited<ReturnType<typeof startedEmbedded>>, "dir" | "running">, whileStopped: () => void = () => undefined) {
  await previous.running.close();
  whileStopped();

  return pageOf(await startedEmbedded(previous.dir));
}

export async function runIdsOn(floor: { url: string; token: string }): Promise<string[]> {
  const answer = await fetch(`${floor.url}/assembly-runs${EVERY_RUN}`, { headers: { authorization: `Bearer ${floor.token}` }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const { items: runs } = (await answer.json()) as { items: { id: string }[] };

  return runs.map(({ id }) => id);
}

export const workerOf = ({ floor }: { floor: { url: string; token: string } }) => createFloorClient({ url: floor.url, token: serviceToken(floor.token) });

/** A worker's `station_run.reported` for a visit, posted to the floor as the floor's own client would. */
export function postReport({ floor }: { floor: { url: string; token: string } }, visit: string, report: object): Promise<Response> {
  const body = { name: "station_run.reported", payload: { visitId: visit, report } };

  return call(floor, "/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, floor.token);
}

export async function reportOutcomeOf({ floor }: { floor: { url: string; token: string } }, visit: string): Promise<string | undefined> {
  const { report } = (await (await call(floor, `/station-runs/${visit}`, {}, floor.token)).json()) as { report: { outcome: string } | null };

  return report?.outcome;
}

/** Waits until the floor's loop has taken `count` reports of the run off the queue, acked or dropped, since a report is only queued when posted. */
export async function reportsHandled({ floor }: { floor: { url: string; token: string } }, run: string, count: number): Promise<void> {
  await vi.waitFor(async () => {
    const { items: reports } = (await (await call(floor, `/events?run=${run}&name=station_run.reported`, {}, floor.token)).json()) as { items: { ackedAt: string | null; droppedAt: string | null }[] };

    expect(reports.filter(({ ackedAt, droppedAt }) => ackedAt !== null || droppedAt !== null)).toHaveLength(count);
  });
}

/** The state a run's `test.changed` frame carries once its status is `status`; `run` narrows it to one run. */
export async function stateWithStatusOf(client: ReturnType<typeof recordingClient>, status: string, run?: string): Promise<unknown> {
  const hasStatus = (frame: { run: string; state: { status: string } }): boolean => frame.state.status === status && (run === undefined || frame.run === run);
  const seen = client.frames.find((frame) => frame.type === "test.changed" && hasStatus(frame));

  if (seen?.type === "test.changed") return seen.state;
  const changed = await client.nextOfType("test.changed");

  return hasStatus(changed) ? changed.state : stateWithStatusOf(client, status, run);
}

export async function changedFrame(client: Client, status: TestRunState["status"]) {
  let changed = await client.nextOfType("test.changed");

  while (changed.state.status !== status) changed = await client.nextOfType("test.changed");

  return changed;
}

export function lastChangedState(client: ReturnType<typeof recordingClient>): unknown {
  const changes = client.frames.flatMap((frame) => (frame.type === "test.changed" ? [frame.state] : []));

  return changes[changes.length - 1] ?? "no test.changed came";
}

export async function answerOf(client: ReturnType<typeof recordingClient>, id: string): Promise<unknown> {
  const frame = await client.next();

  if (frame.type === "refused" && frame.id === id) return `refused: ${frame.reason}`;

  return frame.type === "result" && frame.id === id ? frame.result : answerOf(client, id);
}

export async function refusalOfStart(client: ReturnType<typeof recordingClient>, start: Record<string, unknown>): Promise<string> {
  client.send({ id: "t1", type: "test.start", permission: "acceptEdits", ...start });

  return (await client.nextOfType("refused")).reason;
}

export async function startedRun(client: ReturnType<typeof recordingClient>, workspace: string, ticket = "T-1"): Promise<{ run: string; folder: string }> {
  client.send({ id: "t1", type: "test.start", line: "service-line", workspace, entered: { ticket }, permission: "acceptEdits" });

  return (await answerOf(client, "t1")) as { run: string; folder: string };
}

export async function waitingVisitOf(client: ReturnType<typeof recordingClient>, run: string): Promise<string> {
  const { visits } = (await stateWithStatusOf(client, "waiting", run)) as TestRunState;

  return visits[0].id;
}

/** A run started in a fresh workspace, once its first visit waits; `visit` is that visit's id. */
export async function waitingRun(client: ReturnType<typeof recordingClient>): Promise<{ run: string; folder: string; visit: string }> {
  const { run, folder } = await startedRun(client, emptyWorkspace());

  return { run, folder, visit: await waitingVisitOf(client, run) };
}

/** A run whose only waiting visit was answered success, once the run has settled; `visit` is that visit's id. */
export async function settledRun(client: ReturnType<typeof recordingClient>): Promise<{ run: string; visit: string }> {
  const { run, visit } = await waitingRun(client);

  client.send({ id: "r1", type: "test.report", run, visit, outcome: "success", produced: {} });
  await answerOf(client, "r1");
  await stateWithStatusOf(client, "settled");

  return { run, visit };
}

/** The visits the floor queued a `station_run.abort` for in a run. */
export async function abortedVisitsOn(floor: ReturnType<typeof printedFloor>, run: string): Promise<string[]> {
  const answer = await call(floor, `/events?run=${run}&name=station_run.abort`, {}, floor.token);
  const { items: aborts } = (await answer.json()) as { items: { payload: { visitId: string } }[] };

  return aborts.map(({ payload }) => payload.visitId);
}

/** No file manager is launched: xdg-open and open are not found in an empty PATH, and the failure to open is not an error. */
export function stubEmptyPath(): void {
  vi.stubEnv("PATH", mkdtempSync(join(tmpdir(), "floor-studio-empty-path-")));
}
