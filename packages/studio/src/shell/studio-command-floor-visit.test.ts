import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readTestLine } from "../backend/read-test-line.js";
import { answerActionsOf } from "../test-run/stand-in-actions.js";
import { closeStarted } from "./studio-command.fixtures.js";
import { answerOf, embeddedPage, emptyWorkspace, startedRun, stubEmptyPath, TICKET_NEEDING_COLLECTION, waitingRun, stateWithStatusOf, waitingVisitOf } from "./studio-command-floor-test-start.fixtures.js";

const TEST_TIMEOUT_MS = 15000;
const UNKNOWN_VISIT = "00000000-0000-4000-8000-000000000000";

afterEach(async () => {
  await closeStarted([]);
  vi.unstubAllEnvs();
});

describe("test.visit and folder.open of a run on the embedded floor", () => {
  it("refuses test.visit with the run has no visit when the floor run has no such visit id", async () => {
    const { client } = await embeddedPage();
    const { run } = await waitingRun(client);

    client.send({ id: "v1", type: "test.visit", run, visit: UNKNOWN_VISIT });

    expect(await answerOf(client, "v1")).toEqual(`refused: the run has no visit ${UNKNOWN_VISIT}`);
  }, TEST_TIMEOUT_MS);

  it("refuses test.visit with the run has no visit when the visit id is the one of another floor run", async () => {
    const { client } = await embeddedPage();
    const first = await startedRun(client, emptyWorkspace());
    const second = await startedRun(client, emptyWorkspace(), "T-2");
    const visit = await waitingVisitOf(client, first.run);

    await stateWithStatusOf(client, "waiting", second.run);
    client.send({ id: "v1", type: "test.visit", run: second.run, visit });

    expect(await answerOf(client, "v1")).toEqual(`refused: the run has no visit ${visit}`);
  }, TEST_TIMEOUT_MS);

  it("refuses folder.open with not inside a test run's folder when the path is outside every run folder", async () => {
    const { client } = await embeddedPage();
    const outside = emptyWorkspace();

    await waitingRun(client);
    client.send({ id: "o1", type: "folder.open", path: outside });

    expect(await answerOf(client, "o1")).toEqual(`refused: ${outside} is not inside a test run's folder`);
  }, TEST_TIMEOUT_MS);

  it.each([
    { label: "a path climbing out of the run folder", path: (folder: string) => `${folder}/visits/../../outside`, reason: (path: string) => `${path} is not inside a test run's folder` },
    { label: "a sibling whose name starts with the run folder's", path: (folder: string) => `${folder}-evil`, reason: (path: string) => `${path} is not inside a test run's folder` },
    {
      label: "a file inside the run folder",
      path: (folder: string) => {
        const file = join(folder, "draft.md");

        writeFileSync(file, "A draft.");

        return file;
      },
      reason: (path: string) => `${path} is not a folder`,
    },
  ])("refuses folder.open of $label and opens nothing", async ({ path: pathIn, reason }) => {
    const { client } = await embeddedPage();
    const { folder } = await waitingRun(client);
    const path = pathIn(folder);

    stubEmptyPath();
    client.send({ id: "o1", type: "folder.open", path });

    expect(await answerOf(client, "o1")).toEqual(`refused: ${reason(path)}`);
  }, TEST_TIMEOUT_MS);

  it("answers test.visit with the floor's detail of the waiting builder visit when the ticket T-1 was entered", async () => {
    const { client, dir } = await embeddedPage(TICKET_NEEDING_COLLECTION);
    const { run, visit } = await waitingRun(client);
    const line = await readTestLine(dir, "service-line");

    client.send({ id: "v1", type: "test.visit", run, visit });

    expect(await answerOf(client, "v1")).toEqual({
      visit,
      given: [{ name: "ticket", kind: "value", ref: "T-1", size: 3 }],
      answerActions: answerActionsOf(line, "build"),
    });
  }, TEST_TIMEOUT_MS);

  it("answers folder.open with the opened path when the path is the folder of the followed floor run", async () => {
    const { client } = await embeddedPage();
    const { folder } = await waitingRun(client);

    stubEmptyPath();
    client.send({ id: "o1", type: "folder.open", path: folder });

    expect(await answerOf(client, "o1")).toEqual({ opened: folder });
  }, TEST_TIMEOUT_MS);

  it("answers folder.open with the opened path when the path is a subfolder of the followed floor run's folder", async () => {
    const { client } = await embeddedPage();
    const { folder } = await waitingRun(client);
    const subfolder = join(folder, "notes");

    mkdirSync(subfolder);
    stubEmptyPath();
    client.send({ id: "o1", type: "folder.open", path: subfolder });

    expect(await answerOf(client, "o1")).toEqual({ opened: subfolder });
  }, TEST_TIMEOUT_MS);

  it("refuses folder.open with not inside a test run's folder when the path is a symlink out of the followed floor run's folder", async () => {
    const { client } = await embeddedPage();
    const { folder } = await waitingRun(client);
    const escape = join(folder, "escape");

    symlinkSync(emptyWorkspace(), escape);
    stubEmptyPath();
    client.send({ id: "o1", type: "folder.open", path: escape });

    expect(await answerOf(client, "o1")).toEqual(`refused: ${escape} is not inside a test run's folder`);
  }, TEST_TIMEOUT_MS);
});
