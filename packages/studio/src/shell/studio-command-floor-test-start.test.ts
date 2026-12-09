import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_BLOB_BYTES } from "@re-cinq/floor-assembly-lines";
import { WORKER_COLLECTION } from "../backend/collection-view.fixtures.js";
import { installFakeClaude } from "../backend/embedded-agents.fixtures.js";
import { BRIEF_COLLECTION } from "../backend/floor-run-start.fixtures.js";
import { STORE_FOLDER } from "../backend/store-folder.js";
import { closeStarted } from "./studio-command.fixtures.js";
import { answerOf, embeddedPage, emptyWorkspace, foldersIn, lastChangedState, refusalOfStart, runIdsOn, startedRun, stateWithStatusOf } from "./studio-command-floor-test-start.fixtures.js";

const TEST_TIMEOUT_MS = 15000;
const AGENT_CLAIM_TIMEOUT_MS = 20000;
const briefDirs: string[] = [];

afterEach(async () => {
  briefDirs.splice(0).forEach((briefDir) => rmSync(briefDir, { recursive: true, force: true }));
  await closeStarted([]);
  vi.unstubAllEnvs();
});

describe("test.start on the embedded floor", () => {
  it("refuses with the workspace refusal and leaves the floor without runs when the workspace is not on disk", async () => {
    const { client, floor } = await embeddedPage();
    const workspace = join(emptyWorkspace(), "missing");

    const refusal = await refusalOfStart(client, { line: "service-line", workspace, entered: {} });

    expect({ refusal, runs: await runIdsOn(floor) }).toEqual({ refusal: `the workspace folder ${workspace} is not a folder on disk`, runs: [] });
  });

  it("refuses with the missing line and leaves the workspace empty when the line is nobody-home", async () => {
    const { client, floor } = await embeddedPage();
    const workspace = emptyWorkspace();

    const refusal = await refusalOfStart(client, { line: "nobody-home", workspace, entered: {} });

    expect({ refusal, folders: foldersIn(workspace), runs: await runIdsOn(floor) }).toEqual({ refusal: "the collection has no line nobody-home", folders: [], runs: [] });
  });

  it("refuses with the missing value and leaves the workspace empty when brief-line is given no brief", async () => {
    const { client, floor } = await embeddedPage(BRIEF_COLLECTION);
    const workspace = emptyWorkspace();

    const refusal = await refusalOfStart(client, { line: "brief-line", workspace, entered: {} });

    expect({ refusal, folders: foldersIn(workspace), runs: await runIdsOn(floor) }).toEqual({ refusal: "brief-line cannot start: brief is missing", folders: [], runs: [] });
  });

  it("refuses with the floor's blob cap and removes the run folder again when the brief file is one byte over the cap", async () => {
    const { client, floor } = await embeddedPage(BRIEF_COLLECTION);
    const workspace = emptyWorkspace();
    const briefDir = mkdtempSync(join(tmpdir(), "floor-studio-brief-"));
    const brief = join(briefDir, "brief.md");

    briefDirs.push(briefDir);

    writeFileSync(brief, "a".repeat(MAX_BLOB_BYTES + 1));
    const refusal = await refusalOfStart(client, { line: "brief-line", workspace, entered: { brief } });

    expect({ refusal, folders: foldersIn(workspace), runs: await runIdsOn(floor) }).toEqual({
      refusal: `the floor refused POST /blobs with 413: Payload content length greater than maximum allowed: ${MAX_BLOB_BYTES}`,
      folders: [],
      runs: [],
    });
  }, TEST_TIMEOUT_MS);

  it("answers the floor's run id and a run folder inside the workspace when service-line starts", async () => {
    const { client, floor } = await embeddedPage();
    const workspace = emptyWorkspace();

    const { run, folder } = await startedRun(client, workspace);

    expect({ onFloor: (await runIdsOn(floor)).includes(run), parent: dirname(folder), made: existsSync(folder), inWorkspace: foldersIn(workspace).length }).toEqual({ onFloor: true, parent: workspace, made: true, inWorkspace: 1 });
  });

  it("pushes test.changed for the floor's run with the status waiting once the service station builder waits", async () => {
    const { client, floor } = await embeddedPage();
    const workspace = emptyWorkspace();

    const { run, folder } = await startedRun(client, workspace);

    const state = await stateWithStatusOf(client, "waiting", run);

    expect({ state, onFloor: (await runIdsOn(floor)).includes(run) }).toEqual({ state: expect.objectContaining({ status: "waiting", lineId: "service-line", folder }), onFloor: true });
  }, TEST_TIMEOUT_MS);

  it("answers test.read with the state of the last test.changed for the floor's run", async () => {
    const { client, floor } = await embeddedPage();
    const { run } = await startedRun(client, emptyWorkspace());

    await stateWithStatusOf(client, "waiting", run);
    client.send({ id: "r1", type: "test.read", run });
    const state = await answerOf(client, "r1");

    expect({ state, onFloor: (await runIdsOn(floor)).includes(run) }).toEqual({ state: lastChangedState(client), onFloor: true });
  }, TEST_TIMEOUT_MS);

  it("answers test.read with the permission bypass when service-line starts with permission bypass", async () => {
    const { client } = await embeddedPage();

    client.send({ id: "t1", type: "test.start", line: "service-line", workspace: emptyWorkspace(), entered: { ticket: "T-1" }, permission: "bypass" });
    const { run } = (await answerOf(client, "t1")) as { run: string };

    await stateWithStatusOf(client, "waiting", run);
    client.send({ id: "r1", type: "test.read", run });

    expect(await answerOf(client, "r1")).toMatchObject({ permission: "bypass" });
  }, TEST_TIMEOUT_MS);

  it("refuses with the open run and makes no second folder when service-line starts again for ticket T-1", async () => {
    const { client } = await embeddedPage();
    const workspace = emptyWorkspace();
    const first = await startedRun(client, workspace);

    await stateWithStatusOf(client, "waiting", first.run);
    const foldersBefore = foldersIn(workspace);

    const answer = await startedRun(client, workspace);

    expect({ answer, folders: foldersIn(workspace) }).toEqual({ answer: `refused: line service-line already has an open run ${first.run} for ticket T-1`, folders: foldersBefore });
  }, TEST_TIMEOUT_MS);

  it("runs the agent visit in the run folder and makes nothing under the agents folder when flow starts with permission bypass", async () => {
    briefDirs.push(installFakeClaude(100));
    const { client, dir } = await embeddedPage(WORKER_COLLECTION);
    const agentsFolder = join(dir, STORE_FOLDER, "agents");

    client.send({ id: "t1", type: "test.start", line: "flow", workspace: emptyWorkspace(), entered: { ticket: "T-1" }, permission: "bypass" });
    const { folder } = (await answerOf(client, "t1")) as { run: string; folder: string };
    const entriesOf = (root: string): string[] => (existsSync(root) ? readdirSync(root) : []);
    const visitsRunIn = (root: string): string[] => entriesOf(root).filter((visitId) => existsSync(join(root, visitId, "pid")));

    await vi.waitFor(
      () => {
        if (visitsRunIn(folder).length + visitsRunIn(agentsFolder).length === 0) throw new Error("still waiting for the agent visit to start");
      },
      { timeout: AGENT_CLAIM_TIMEOUT_MS },
    );

    expect({ ranInRunFolder: visitsRunIn(folder).length === 1, agentsRootEntries: entriesOf(agentsFolder) }).toEqual({ ranInRunFolder: true, agentsRootEntries: [] });
  }, AGENT_CLAIM_TIMEOUT_MS + TEST_TIMEOUT_MS);
});
