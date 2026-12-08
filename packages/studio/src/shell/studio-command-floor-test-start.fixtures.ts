import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openClient } from "../backend/studio.fixtures.js";
import { SERVICE_LINE_COLLECTION } from "../backend/test-run.fixtures.js";
import { recordingClient } from "./studio-command.fixtures.js";
import { printedFloor, startedEmbedded } from "./studio-command-embedded-floor.fixtures.js";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { collectionOnDisk } from "../backend/studio.fixtures.js";

const REQUEST_TIMEOUT_MS = 5000;
const EVERY_RUN = "?since=1970-01-01T00:00:00.000Z";

export const emptyWorkspace = (): string => mkdtempSync(join(tmpdir(), "floor-studio-workspace-"));

export const foldersIn = (workspace: string): string[] => readdirSync(workspace);

const KEYED_SERVICE_COLLECTION: readonly CollectionFile[] = SERVICE_LINE_COLLECTION.map((file) => ({
  ...file,
  text: file.text.replace("  nodes:\n", "  args:\n    ticket:\n      kind: value\n      subject: true\n  nodes:\n"),
}));

export async function embeddedPage(files: readonly CollectionFile[] = KEYED_SERVICE_COLLECTION) {
  const started = await startedEmbedded(collectionOnDisk(files));
  const { fragment, origin } = started;
  const client = recordingClient(await openClient(fragment.get("socket") ?? "", { token: fragment.get("token") ?? "", origin }));

  await client.next();

  return { ...started, client, floor: printedFloor(started.dir) };
}

export async function runIdsOn(floor: { url: string; token: string }): Promise<string[]> {
  const answer = await fetch(`${floor.url}/assembly-runs${EVERY_RUN}`, { headers: { authorization: `Bearer ${floor.token}` }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const { items: runs } = (await answer.json()) as { items: { id: string }[] };

  return runs.map(({ id }) => id);
}

export async function waitingStateOf(client: ReturnType<typeof recordingClient>, run: string): Promise<unknown> {
  const seen = client.frames.find((frame) => frame.type === "test.changed" && frame.run === run && frame.state.status === "waiting");

  if (seen?.type === "test.changed") return seen.state;
  const changed = await client.nextOfType("test.changed");

  return changed.run === run && changed.state.status === "waiting" ? changed.state : waitingStateOf(client, run);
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

export async function startedRun(client: ReturnType<typeof recordingClient>, workspace: string): Promise<{ run: string; folder: string }> {
  client.send({ id: "t1", type: "test.start", line: "service-line", workspace, entered: { ticket: "T-1" }, permission: "acceptEdits" });

  return (await answerOf(client, "t1")) as { run: string; folder: string };
}
