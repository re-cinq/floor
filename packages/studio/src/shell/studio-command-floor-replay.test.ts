import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { blobHashOf } from "@re-cinq/floor-assembly-lines";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CollectionFile } from "@re-cinq/floor-pipeline";
import { floorClientOf } from "../backend/floor-client.js";
import { OTHER_LINE_WITH_UNSET_MCP_URL, workerWithMcpUrlSetting } from "../backend/floor-run-start.fixtures.js";
import { EVIDENCE_SERVICE_COLLECTION } from "../backend/test-run.fixtures.js";
import type { TestRunState } from "../test-run/test-run-state.js";
import { closeStarted, type recordingClient } from "./studio-command.fixtures.js";
import { answerOf, embeddedPage, emptyWorkspace, foldersIn, KEYED_ENUM_DIGEST_COLLECTION, runIdsOn, settledRun, stateWithStatusOf, waitingRun } from "./studio-command-floor-test-start.fixtures.js";

const TEST_TIMEOUT_MS = 15000;
const UNKNOWN_VISIT = "00000000-0000-4000-8000-000000000000";

type Client = ReturnType<typeof recordingClient>;

const PUBLISHING_SERVICE_COLLECTION: readonly CollectionFile[] = KEYED_ENUM_DIGEST_COLLECTION.map((file) => ({ ...file, text: file.text.replace("    kind: human\n", "    kind: service\n") }));

const RECEIPTING_COLLECTION: readonly CollectionFile[] = PUBLISHING_SERVICE_COLLECTION.map((file) => ({ ...file, text: file.text.replace(/ {4}produces: \[\]\n$/, "    produces:\n      - name: receipt\n        kind: file\n") }));

const REJECTABLE_EDITS: readonly (readonly [string, string])[] = [
  ["    outcomes:\n      - approved\n", "    outcomes:\n      - approved\n      - rejected\n"],
  ["      to: done\n      on: approved\n", "      to: done\n      on: approved\n    - from: publish\n      to: stopped\n      on: rejected\n"],
  ["    produces: []\n", "    produces:\n      - name: note\n        kind: value\n"],
];

const REJECTABLE_PUBLISHING_COLLECTION: readonly CollectionFile[] = PUBLISHING_SERVICE_COLLECTION.map((file) => ({
  ...file,
  text: REJECTABLE_EDITS.reduce((text, [from, to]) => text.replace(from, to), file.text),
}));

const withAuditAfterRejection = (text: string): string =>
  text
    .replace("    - id: done\n", "    - id: audit\n      station: work\n    - id: done\n")
    .replace("      on: approved\n", "      on: approved\n    - from: publish\n      to: audit\n      on: rejected\n    - from: audit\n      to: done\n      on: success\n")
    .replace("    outcomes:\n      - approved\n", "    outcomes:\n      - approved\n      - rejected\n")
    .concat("  work:\n    description: Works the ticket.\n    kind: agent\n    agent_definition: worker\n    outcomes:\n      - success\n    needs:\n      - name: ticket\n        kind: value\n    produces: []\n");

async function replayedPublishOf(collection: readonly CollectionFile[]): Promise<unknown> {
  const { client } = await embeddedPage(collection);
  const { run, publishVisit } = await settledRunOf(client, { produced: { digest: "abc" } });

  client.send({ id: "p1", type: "test.replay", run, visit: publishVisit, permission: "acceptEdits" });

  return answerOf(client, "p1");
}

afterEach(async () => {
  await closeStarted([]);
  vi.unstubAllEnvs();
});

async function runStateOf(client: Client, status: "waiting" | "settled", run: string): Promise<TestRunState> {
  return (await stateWithStatusOf(client, status, run)) as TestRunState;
}

async function settledRunOf(client: Client, built: { produced: Record<string, string>; files?: Record<string, { pasted: string }> }): Promise<{ run: string; publishVisit: string }> {
  const { run, visit: buildVisit } = await waitingRun(client);

  await reported(client, "r1", { run, visit: buildVisit, outcome: "success", ...built });
  const { visits } = await stateWithVisitsOf(client, run, 2);

  await reported(client, "r2", { run, visit: visits[1].id, outcome: "approved", produced: {} });
  await stateWithStatusOf(client, "settled", run);

  return { run, publishVisit: visits[1].id };
}

async function replayPickingReceipt(pickedOf: (path: string) => string, { unreadable = false } = {}) {
  const { client } = await embeddedPage(RECEIPTING_COLLECTION);
  const { run, publishVisit } = await settledRunOf(client, { produced: { digest: "abc" } });
  const receipt = join(emptyWorkspace(), "receipt.txt");

  writeFileSync(receipt, "paid");
  if (unreadable) chmodSync(receipt, 0o000);
  vi.stubEnv("HOME", dirname(receipt));
  client.send({ id: "p1", type: "test.replay", run, visit: publishVisit, permission: "acceptEdits", answer: { outcome: "approved", produced: {}, files: { receipt: { picked: pickedOf(receipt) } } } });

  return { client, run, receipt, replay: (await answerOf(client, "p1")) as { run: string } };
}

async function replayedFromPublish(client: Client): Promise<{ source: { run: string; publishVisit: string }; replay: { run: string; folder: string } }> {
  const source = await settledRunOf(client, { produced: { digest: "abc" } });

  client.send({ id: "p1", type: "test.replay", run: source.run, visit: source.publishVisit, permission: "acceptEdits" });

  return { source, replay: (await answerOf(client, "p1")) as { run: string; folder: string } };
}

async function waitingReplayFromPublish(client: Client): Promise<{ source: { run: string; publishVisit: string }; replayed: TestRunState }> {
  const { source, replay } = await replayedFromPublish(client);

  return { source, replayed: await runStateOf(client, "waiting", replay.run) };
}

async function stateWithVisitsOf(client: Client, run: string, count: number): Promise<TestRunState> {
  const hasVisits = ({ run: framed, state }: { run: string; state: TestRunState }): boolean => framed === run && state.visits.length === count && state.status === "waiting";
  const seen = client.frames.find((frame) => frame.type === "test.changed" && hasVisits(frame));

  if (seen?.type === "test.changed") return seen.state as TestRunState;
  const changed = await client.nextOfType("test.changed");

  return hasVisits(changed) ? (changed.state as TestRunState) : stateWithVisitsOf(client, run, count);
}

async function reported(client: Client, id: string, report: { run: string; visit: string; outcome: string; produced: Record<string, string>; files?: Record<string, { pasted: string }> }): Promise<void> {
  client.send({ id, type: "test.report", ...report });
  await answerOf(client, id);
}

const withTicketArg = (text: string): string => text.replace("  nodes:\n", "  args:\n    ticket:\n      kind: value\n      subject: true\n  nodes:\n");
const PUBLISHING_EVIDENCE_COLLECTION: readonly CollectionFile[] = EVIDENCE_SERVICE_COLLECTION.map(({ path, text }) => ({ path, text: withTicketArg(text.replace("    kind: human\n", "    kind: service\n")) }));

const settledEvidenceRun = (client: Client): Promise<{ run: string; publishVisit: string }> => settledRunOf(client, { produced: { digest: "abc" }, files: { evidence: { pasted: "{}" } } });

describe("test.replay of a run on the embedded floor", () => {
  it("refuses with cancel run before replaying from it and starts no run when the floor run is still waiting", async () => {
    const { client, floor } = await embeddedPage();
    const { run, visit } = await waitingRun(client);

    client.send({ id: "p1", type: "test.replay", run, visit, permission: "acceptEdits" });

    expect({ answer: await answerOf(client, "p1"), runs: await runIdsOn(floor) }).toEqual({ answer: `refused: cancel run ${run} before replaying from it`, runs: [run] });
  }, TEST_TIMEOUT_MS);

  it("refuses with the run has no visit when the visit id is not one of the floor run's visits", async () => {
    const { client } = await embeddedPage();
    const { run } = await settledRun(client);

    client.send({ id: "p1", type: "test.replay", run, visit: UNKNOWN_VISIT, permission: "acceptEdits" });

    expect(await answerOf(client, "p1")).toEqual(`refused: run ${run} has no visit ${UNKNOWN_VISIT}`);
  }, TEST_TIMEOUT_MS);

  it("starts a new floor run at the second node with the start item ticket T-1 and the first node's digest abc in its bag when replaying from the publish visit", async () => {
    const { client } = await embeddedPage(PUBLISHING_SERVICE_COLLECTION);
    const { source, replayed } = await waitingReplayFromPublish(client);

    expect(replayed).toMatchObject({ visits: [{ nodeId: "build", copiedFrom: source.run }, { nodeId: "publish", floorVisitId: expect.any(String) }], bag: [{ name: "digest", ref: "abc" }, { name: "ticket", ref: "T-1" }] });
  }, TEST_TIMEOUT_MS);

  it("replays service-line when other-line's agent has an mcp_servers url left as ${LORE_MCP_URL}", async () => {
    expect(await replayedPublishOf([...PUBLISHING_SERVICE_COLLECTION, ...OTHER_LINE_WITH_UNSET_MCP_URL])).toEqual({ run: expect.any(String), folder: expect.any(String) });
  }, TEST_TIMEOUT_MS);

  it("replays the line with its agent's mcp_servers url filled from LORE_MCP_URL in the studio's environment", async () => {
    vi.stubEnv("LORE_MCP_URL", "http://127.0.0.1:7/mcp");
    const [, mcpAgent] = workerWithMcpUrlSetting();
    const line = PUBLISHING_SERVICE_COLLECTION.map((file) => ({ ...file, text: withAuditAfterRejection(file.text) }));
    expect(await replayedPublishOf([...line, { ...mcpAgent, path: "service-line/agents/worker.md" }])).toEqual({ run: expect.any(String), folder: expect.any(String) });
  }, TEST_TIMEOUT_MS);

  it("refuses with the file is not on disk and starts no run when a need's file path does not exist", async () => {
    const { client, floor } = await embeddedPage(PUBLISHING_EVIDENCE_COLLECTION);
    const { run, publishVisit } = await settledEvidenceRun(client);
    const missing = join(emptyWorkspace(), "gone.json");
    const runsBefore = await runIdsOn(floor);

    client.send({ id: "p1", type: "test.replay", run, visit: publishVisit, permission: "acceptEdits", needs: { evidence: missing } });

    expect({ answer: await answerOf(client, "p1"), runs: await runIdsOn(floor) }).toEqual({ answer: `refused: evidence: the file ${missing} is not on disk`, runs: runsBefore });
  }, TEST_TIMEOUT_MS);

  it("refuses with the line on disk no longer sends the build visit's success to publish and starts no run when the line was edited after the source run", async () => {
    const { client, floor, dir } = await embeddedPage(PUBLISHING_SERVICE_COLLECTION);
    const { run, publishVisit } = await settledRunOf(client, { produced: { digest: "abc" } });
    const linePath = join(dir, "service-line", "assembly-line.yaml");
    const runsBefore = await runIdsOn(floor);

    writeFileSync(linePath, readFileSync(linePath, "utf8").replace("to: publish\n      on: success", "to: stopped\n      on: success"));
    client.send({ id: "p1", type: "test.replay", run, visit: publishVisit, permission: "acceptEdits" });

    expect({ answer: await answerOf(client, "p1"), runs: await runIdsOn(floor) }).toEqual({ answer: "refused: the line on disk no longer sends 001-build-1's success to publish", runs: runsBefore });
  }, TEST_TIMEOUT_MS);

  it("carries the permission bypass into the new run's state when the replay is sent with permission bypass", async () => {
    const { client } = await embeddedPage(PUBLISHING_SERVICE_COLLECTION);
    const { run, publishVisit } = await settledRunOf(client, { produced: { digest: "abc" } });

    client.send({ id: "p1", type: "test.replay", run, visit: publishVisit, permission: "bypass" });
    const replay = (await answerOf(client, "p1")) as { run: string };

    expect(await runStateOf(client, "waiting", replay.run)).toMatchObject({ permission: "bypass" });
  }, TEST_TIMEOUT_MS);

  it("refuses with the need's path is not on disk and starts no run when a file need is an existing folder", async () => {
    const { client, floor } = await embeddedPage(PUBLISHING_EVIDENCE_COLLECTION);
    const { run, publishVisit } = await settledEvidenceRun(client);
    const folder = emptyWorkspace();
    const runsBefore = await runIdsOn(floor);

    client.send({ id: "p1", type: "test.replay", run, visit: publishVisit, permission: "acceptEdits", needs: { evidence: folder } });

    expect({ answer: await answerOf(client, "p1"), runs: await runIdsOn(floor) }).toEqual({ answer: `refused: evidence: the file ${folder} is not on disk`, runs: runsBefore });
  }, TEST_TIMEOUT_MS);

  it("refuses with the picked file is not on disk and starts no run when the answer picks a receipt path that is missing", async () => {
    const { client, floor } = await embeddedPage(RECEIPTING_COLLECTION);
    const { run, publishVisit } = await settledRunOf(client, { produced: { digest: "abc" } });
    const missing = join(emptyWorkspace(), "gone.txt");
    const runsBefore = await runIdsOn(floor);

    client.send({ id: "p1", type: "test.replay", run, visit: publishVisit, permission: "acceptEdits", answer: { outcome: "approved", produced: {}, files: { receipt: { picked: missing } } } });

    expect({ answer: await answerOf(client, "p1"), runs: await runIdsOn(floor) }).toEqual({ answer: `refused: receipt: the picked file ${missing} is not on disk`, runs: runsBefore });
  }, TEST_TIMEOUT_MS);

  it("refuses with the file's reason and starts no run when an agent file added to the line's folder after the source run has no image", async () => {
    const { client, floor, dir } = await embeddedPage(PUBLISHING_SERVICE_COLLECTION);
    const { run, publishVisit } = await settledRunOf(client, { produced: { digest: "abc" } });
    const runsBefore = await runIdsOn(floor);

    mkdirSync(join(dir, "service-line", "agents"));
    writeFileSync(join(dir, "service-line", "agents", "spare.md"), "---\ntimeout_minutes: 10\n---\nHelp out.\n");
    client.send({ id: "p1", type: "test.replay", run, visit: publishVisit, permission: "acceptEdits" });

    expect({ answer: await answerOf(client, "p1"), runs: await runIdsOn(floor) }).toEqual({
      answer: "refused: service-line/agents/spare.md: spare has no image, and a full agent definition needs a prompt, an image and timeout_minutes",
      runs: runsBefore,
    });
  }, TEST_TIMEOUT_MS);

  it("opens the replayed publish visit on the station as saved now when the publisher gained a produce after the source run", async () => {
    const { client, floor, dir } = await embeddedPage(PUBLISHING_SERVICE_COLLECTION);
    const { run, publishVisit } = await settledRunOf(client, { produced: { digest: "abc" } });
    const linePath = join(dir, "service-line", "assembly-line.yaml");
    const stationHashOf = async (runId: string): Promise<string | null | undefined> => (await floorClientOf(floor).stationRuns.list({ run: runId, node: "publish" })).at(-1)?.stationHash;

    writeFileSync(linePath, readFileSync(linePath, "utf8").replace("    produces: []\n", "    produces:\n      - name: note\n        kind: value\n"));
    client.send({ id: "p1", type: "test.replay", run, visit: publishVisit, permission: "acceptEdits" });
    const replay = (await answerOf(client, "p1")) as { run: string };
    await stateWithStatusOf(client, "waiting", replay.run);

    expect(await stationHashOf(replay.run)).not.toEqual(await stationHashOf(run));
  }, TEST_TIMEOUT_MS);

  it("refuses with the node has no need and starts no run when a need is one its station does not declare", async () => {
    const { client, floor } = await embeddedPage(PUBLISHING_EVIDENCE_COLLECTION);
    const { run, publishVisit } = await settledEvidenceRun(client);
    const runsBefore = await runIdsOn(floor);

    client.send({ id: "p1", type: "test.replay", run, visit: publishVisit, permission: "acceptEdits", needs: { colour: "red" } });

    expect({ answer: await answerOf(client, "p1"), runs: await runIdsOn(floor) }).toEqual({ answer: "refused: publish has no need colour: its station publisher needs digest, evidence", runs: runsBefore });
  }, TEST_TIMEOUT_MS);

  it("starts the new floor run with digest def in its bag when a value need digest is def", async () => {
    const { client } = await embeddedPage(PUBLISHING_EVIDENCE_COLLECTION);
    const { run, publishVisit } = await settledEvidenceRun(client);

    client.send({ id: "p1", type: "test.replay", run, visit: publishVisit, permission: "acceptEdits", needs: { digest: "def" } });
    const replay = (await answerOf(client, "p1")) as { run: string };
    const replayed = await stateWithStatusOf(client, "waiting", replay.run);

    expect(replayed).toMatchObject({ bag: expect.arrayContaining([expect.objectContaining({ name: "digest", kind: "value", ref: "def" }), expect.objectContaining({ name: "ticket", kind: "value", ref: "T-1" })]) });
  }, TEST_TIMEOUT_MS);

  it("starts the new floor run with the file need evidence kept as the source's hash when evidence is that hash", async () => {
    const { client } = await embeddedPage(PUBLISHING_EVIDENCE_COLLECTION);
    const { run, publishVisit } = await settledEvidenceRun(client);
    const evidenceHash = blobHashOf(Buffer.from("{}"));

    client.send({ id: "p1", type: "test.replay", run, visit: publishVisit, permission: "acceptEdits", needs: { evidence: evidenceHash } });
    const replay = await answerOf(client, "p1");

    const replayed = await runStateOf(client, "waiting", (replay as { run: string }).run);

    expect({ replay, bag: replayed.bag }).toMatchObject({ replay: { run: expect.any(String), folder: expect.any(String) }, bag: expect.arrayContaining([expect.objectContaining({ name: "evidence", kind: "file", ref: evidenceHash })]) });
  }, TEST_TIMEOUT_MS);

  it.each([
    { entered: "a file path", needOf: (path: string) => path },
    { entered: "a ~ path and HOME is its folder", needOf: (path: string) => `~/${basename(path)}` },
  ])("starts the new floor run with the file need evidence stored as a blob of its content when evidence is $entered", async ({ needOf }) => {
    const { client } = await embeddedPage(PUBLISHING_EVIDENCE_COLLECTION);
    const { run, publishVisit } = await settledEvidenceRun(client);
    const path = join(emptyWorkspace(), "evidence.json");

    writeFileSync(path, '{"edited":true}');
    vi.stubEnv("HOME", dirname(path));
    client.send({ id: "p1", type: "test.replay", run, visit: publishVisit, permission: "acceptEdits", needs: { evidence: needOf(path) } });
    const replay = (await answerOf(client, "p1")) as { run: string };
    const replayed = await stateWithStatusOf(client, "waiting", replay.run);

    expect(replayed).toMatchObject({ bag: expect.arrayContaining([expect.objectContaining({ name: "evidence", kind: "file", ref: blobHashOf(Buffer.from('{"edited":true}')) })]) });
  }, TEST_TIMEOUT_MS);

  it("settles the new floor run with the publish visit's report carrying the hash of the receipt's content when the answer picks ~/receipt.txt and HOME is its folder", async () => {
    const { client, run, replay } = await replayPickingReceipt((path) => `~/${basename(path)}`);
    const settled = await runStateOf(client, "settled", replay.run);

    expect(settled).toMatchObject({ visits: [{ nodeId: "build", copiedFrom: run }, { nodeId: "publish", report: { outcome: "approved", produced: { receipt: blobHashOf(Buffer.from("paid")) } } }] });
  }, TEST_TIMEOUT_MS);

  it.each([
    { name: "the answer's outcome rejected is not one of the station's outcomes", edit: { answer: { outcome: "rejected", produced: {} } }, refusal: "refused: publish cannot report rejected: its station publisher has the outcomes approved" },
    { name: "both an answer and needs come", edit: { answer: { outcome: "approved", produced: {} }, needs: { digest: "def" } }, refusal: "refused: a replay takes an answer or needs, not both" },
    { name: "the replay is sent without a permission", edit: { permission: undefined }, refusal: expect.stringContaining("at permission") },
  ])("refuses with $refusal and starts no run when $name", async ({ edit, refusal }) => {
    const { client, floor } = await embeddedPage(PUBLISHING_SERVICE_COLLECTION);
    const { run, publishVisit } = await settledRunOf(client, { produced: { digest: "abc" } });
    const runsBefore = await runIdsOn(floor);

    client.send({ id: "p1", type: "test.replay", run, visit: publishVisit, permission: "acceptEdits", ...edit });

    expect({ answer: await answerOf(client, "p1"), runs: await runIdsOn(floor) }).toEqual({ answer: refusal, runs: runsBefore });
  }, TEST_TIMEOUT_MS);

  it("settles the new floor run with the publish visit reporting rejected with note too late when the replay answers rejected with note too late", async () => {
    const { client } = await embeddedPage(REJECTABLE_PUBLISHING_COLLECTION);
    const { run, publishVisit } = await settledRunOf(client, { produced: { digest: "abc" } });

    client.send({ id: "p1", type: "test.replay", run, visit: publishVisit, permission: "acceptEdits", answer: { outcome: "rejected", produced: { note: "too late" } } });
    const replay = (await answerOf(client, "p1")) as { run: string };
    const replayed = await stateWithStatusOf(client, "settled", replay.run);

    expect(replayed).toMatchObject({ visits: [{ nodeId: "build", copiedFrom: run }, { nodeId: "publish", report: { outcome: "rejected", produced: { note: "too late" } } }] });
  }, TEST_TIMEOUT_MS);

  it("leaves the replayed visit unreported and shows the read failure as the run's problem when the answer's picked file cannot be read", async () => {
    const { client, run, receipt, replay } = await replayPickingReceipt((path) => path, { unreadable: true });

    const problemOf = async (): Promise<TestRunState> => {
      const seen = client.frames.find((frame) => frame.type === "test.changed" && frame.run === replay.run && (frame.state as TestRunState).problem !== undefined);

      return seen?.type === "test.changed" ? (seen.state as TestRunState) : (await client.nextOfType("test.changed"), problemOf());
    };

    expect(await problemOf()).toMatchObject({ status: "waiting", problem: `EACCES: permission denied, open '${receipt}'`, visits: [{ nodeId: "build", copiedFrom: run }, { nodeId: "publish", report: null }] });
  }, TEST_TIMEOUT_MS);

  it("settles the new floor run with the publish visit's report carrying the source's receipt hash when the answer keeps that hash as its picked file", async () => {
    const { client } = await embeddedPage(RECEIPTING_COLLECTION);
    const { run, visit: buildVisit } = await waitingRun(client);

    await reported(client, "r1", { run, visit: buildVisit, outcome: "success", produced: { digest: "abc" } });
    const { visits } = await stateWithVisitsOf(client, run, 2);

    await reported(client, "r2", { run, visit: visits[1].id, outcome: "approved", produced: {}, files: { receipt: { pasted: "paid" } } });
    await stateWithStatusOf(client, "settled", run);
    const receiptHash = blobHashOf(Buffer.from("paid"));

    client.send({ id: "p1", type: "test.replay", run, visit: visits[1].id, permission: "acceptEdits", answer: { outcome: "approved", produced: {}, files: { receipt: { picked: receiptHash } } } });
    const replay = await answerOf(client, "p1");

    const settled = await runStateOf(client, "settled", (replay as { run: string }).run);

    expect({ replay, visits: settled.visits }).toMatchObject({ replay: { run: expect.any(String), folder: expect.any(String) }, visits: [{ nodeId: "build", copiedFrom: run }, { nodeId: "publish", report: { outcome: "approved", produced: { receipt: receiptHash } } }] });
  }, TEST_TIMEOUT_MS);

  it("refuses with the open run and makes no second folder when the same publish visit is replayed again for ticket T-1", async () => {
    const { client } = await embeddedPage(PUBLISHING_SERVICE_COLLECTION);
    const { source, replay } = await replayedFromPublish(client);

    await stateWithStatusOf(client, "waiting", replay.run);
    const workspace = dirname(replay.folder);
    const foldersBefore = foldersIn(workspace);

    client.send({ id: "p2", type: "test.replay", run: source.run, visit: source.publishVisit, permission: "acceptEdits" });

    expect({ answer: await answerOf(client, "p2"), folders: foldersIn(workspace) }).toEqual({ answer: `refused: line service-line already has an open run ${replay.run} for ticket T-1`, folders: foldersBefore });
  }, TEST_TIMEOUT_MS);

  it("refuses test.visit with the run has no visit when the id is neither the replay's own nor a copied visit", async () => {
    const { client } = await embeddedPage(PUBLISHING_SERVICE_COLLECTION);
    const { replay } = await replayedFromPublish(client);

    client.send({ id: "v1", type: "test.visit", run: replay.run, visit: UNKNOWN_VISIT });

    expect(await answerOf(client, "v1")).toEqual(`refused: the run has no visit ${UNKNOWN_VISIT}`);
  }, TEST_TIMEOUT_MS);

  it("carries replayOf the source run and the publish visit in the new run's state when replaying from the publish visit", async () => {
    const { client } = await embeddedPage(PUBLISHING_SERVICE_COLLECTION);
    const { source, replayed } = await waitingReplayFromPublish(client);

    expect(replayed).toMatchObject({ replayOf: { run: source.run, visit: source.publishVisit } });
  }, TEST_TIMEOUT_MS);

  it("carries the source publish visit's label 002-publish-1 in replayOf when replaying from the publish visit", async () => {
    const { client } = await embeddedPage(PUBLISHING_SERVICE_COLLECTION);
    const { source, replayed } = await waitingReplayFromPublish(client);

    expect(replayed).toMatchObject({ replayOf: { run: source.run, visit: source.publishVisit, label: "002-publish-1" } });
  }, TEST_TIMEOUT_MS);

  it("lists the source's build visit copiedFrom the source run before the new publish visit when replaying from the publish visit", async () => {
    const { client } = await embeddedPage(PUBLISHING_SERVICE_COLLECTION);
    const { source, replayed } = await waitingReplayFromPublish(client);
    const [buildVisit] = (await stateWithVisitsOf(client, source.run, 2)).visits;

    expect(replayed).toMatchObject({ visits: [{ ...buildVisit, copiedFrom: source.run }, { nodeId: "publish" }] });
  }, TEST_TIMEOUT_MS);

  it("answers test.visit of the replay with the source's detail of its build visit when the id is the copied build visit", async () => {
    const { client } = await embeddedPage(PUBLISHING_SERVICE_COLLECTION);
    const { source, replay } = await replayedFromPublish(client);
    const [buildVisit] = (await stateWithVisitsOf(client, source.run, 2)).visits;

    client.send({ id: "v1", type: "test.visit", run: source.run, visit: buildVisit.id });
    const sourceDetail = await answerOf(client, "v1");

    client.send({ id: "v2", type: "test.visit", run: replay.run, visit: buildVisit.id });

    expect(await answerOf(client, "v2")).toEqual(sourceDetail);
  }, TEST_TIMEOUT_MS);
});
