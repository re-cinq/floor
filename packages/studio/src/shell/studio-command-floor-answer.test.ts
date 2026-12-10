import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_BLOB_BYTES } from "@re-cinq/floor-assembly-lines";
import { call } from "../backend/embedded-floor.fixtures.js";
import { closeStarted } from "./studio-command.fixtures.js";
import { answerOf, embeddedPage, KEYED_ENUM_DIGEST_COLLECTION, KEYED_NOTES_COLLECTION, settledRun, stateWithStatusOf, waitingRun } from "./studio-command-floor-test-start.fixtures.js";

const TEST_TIMEOUT_MS = 15000;
const UNKNOWN_VISIT = "00000000-0000-4000-8000-000000000000";
const NOTES_TEXT = "remember the milk\n";
const REPORTED_NOTES = { produced: { notes: expect.stringMatching(/^sha256-[0-9a-f]{64}$/) }, bytes: NOTES_TEXT };

type Page = Awaited<ReturnType<typeof embeddedPage>>;

afterEach(async () => {
  await closeStarted([]);
  vi.unstubAllEnvs();
});

async function openVisitIdsOn(floor: Page["floor"], run: string): Promise<string[]> {
  const answer = await call(floor, `/station-runs?run=${run}&open=true`, {}, floor.token);
  const { items: openVisits } = (await answer.json()) as { items: { id: string }[] };

  return openVisits.map(({ id }) => id);
}

const settledStateOf = (client: Page["client"]): Promise<unknown> => stateWithStatusOf(client, "settled");

async function answerAndOpenVisits({ client, floor }: Page, run: string): Promise<{ answer: unknown; open: string[] }> {
  return { answer: await answerOf(client, "r1"), open: await openVisitIdsOn(floor, run) };
}

async function answerAndNotesBlob({ client, floor }: Page, visit: string): Promise<unknown> {
  const answer = await answerOf(client, "r1");

  await settledStateOf(client);

  return { answer, ...(await notesBlobOf(floor, visit)) };
}

async function notesBlobOf(floor: Page["floor"], visit: string): Promise<{ produced?: { notes: string }; bytes: string }> {
  const { report } = (await (await call(floor, `/station-runs/${visit}`, {}, floor.token)).json()) as { report: { produced?: { notes: string } } };
  const blob = await call(floor, `/blobs/${report.produced?.notes}`, {}, floor.token);

  return { produced: report.produced, bytes: await blob.text() };
}

describe("test.report on the embedded floor", () => {
  it("refuses with the station's outcomes and leaves the floor's visit open when the outcome is approved", async () => {
    const page = await embeddedPage();
    const { run, visit } = await waitingRun(page.client);

    page.client.send({ id: "r1", type: "test.report", run, visit, outcome: "approved", produced: {} });

    expect(await answerAndOpenVisits(page, run)).toEqual({
      answer: "refused: build cannot report approved: its station builder has the outcomes success, failed",
      open: [visit],
    });
  }, TEST_TIMEOUT_MS);

  it("refuses with the allowed values and leaves the floor's visit open when digest is zzz outside abc, def", async () => {
    const page = await embeddedPage(KEYED_ENUM_DIGEST_COLLECTION);
    const { run, visit } = await waitingRun(page.client);

    page.client.send({ id: "r1", type: "test.report", run, visit, outcome: "success", produced: { digest: "zzz" } });

    expect(await answerAndOpenVisits(page, run)).toEqual({
      answer: "refused: digest cannot be zzz: station builder allows abc, def",
      open: [visit],
    });
  }, TEST_TIMEOUT_MS);

  it("refuses with digest is required and leaves the floor's visit open when build reports success without a digest", async () => {
    const page = await embeddedPage(KEYED_ENUM_DIGEST_COLLECTION);
    const { run, visit } = await waitingRun(page.client);

    page.client.send({ id: "r1", type: "test.report", run, visit, outcome: "success", produced: {} });

    expect(await answerAndOpenVisits(page, run)).toEqual({
      answer: "refused: digest is required when build reports success",
      open: [visit],
    });
  }, TEST_TIMEOUT_MS);

  it("refuses with the run has no visit and leaves the floor's visit open when the visit id is unknown", async () => {
    const page = await embeddedPage();
    const { run, visit } = await waitingRun(page.client);

    page.client.send({ id: "r1", type: "test.report", run, visit: UNKNOWN_VISIT, outcome: "success", produced: {} });

    expect(await answerAndOpenVisits(page, run)).toEqual({
      answer: `refused: the run has no visit ${UNKNOWN_VISIT}`,
      open: [visit],
    });
  }, TEST_TIMEOUT_MS);

  it("answers reported and settles the run finished with the visit closed when build reports success", async () => {
    const page = await embeddedPage();
    const { run, visit } = await waitingRun(page.client);

    page.client.send({ id: "r1", type: "test.report", run, visit, outcome: "success", produced: {} });
    const answer = await answerOf(page.client, "r1");

    expect({ answer, settled: await settledStateOf(page.client), open: await openVisitIdsOn(page.floor, run) }).toMatchObject({
      answer: { reported: visit },
      settled: { status: "settled", ending: { outcome: "finished" } },
      open: [],
    });
  }, TEST_TIMEOUT_MS);

  it.each(["success", "failed"] as const)(
    "refuses with visit 001-build-1 has already reported success and keeps the run finished with one report when the same visit is then reported %s",
    async (outcome) => {
      const { client, floor } = await embeddedPage();
      const { run, visit } = await settledRun(client);

      client.send({ id: "r2", type: "test.report", run, visit, outcome, produced: {} });

      const second = await answerOf(client, "r2");
      const visitOnFloor = await (await call(floor, `/station-runs/${visit}`, {}, floor.token)).json();
      const { items: reports } = (await (await call(floor, `/events?run=${run}&name=station_run.reported`, {}, floor.token)).json()) as { items: unknown[] };

      expect({ second, settled: await settledStateOf(client), visitOnFloor, reports: reports.length }).toMatchObject({
        second: "refused: visit 001-build-1 has already reported success",
        settled: { status: "settled", ending: { outcome: "finished" } },
        visitOnFloor: { report: { outcome: "success" } },
        reports: 1,
      });
    },
    TEST_TIMEOUT_MS,
  );

  it.each([
    { picked: "picked from disk", pickedOf: (path: string) => path },
    { picked: "picked as a ~ path and HOME is the file's folder", pickedOf: (path: string) => `~/${basename(path)}` },
  ])("reports notes as a blob the floor holds with the picked file's bytes when notes is $picked", async ({ pickedOf }) => {
    const page = await embeddedPage(KEYED_NOTES_COLLECTION);
    const { run, visit } = await waitingRun(page.client);
    const notesPath = join(mkdtempSync(join(tmpdir(), "floor-studio-notes-")), "notes.md");

    writeFileSync(notesPath, NOTES_TEXT);
    vi.stubEnv("HOME", dirname(notesPath));
    page.client.send({ id: "r1", type: "test.report", run, visit, outcome: "success", produced: {}, files: { notes: { picked: pickedOf(notesPath) } } });

    expect(await answerAndNotesBlob(page, visit)).toEqual({ answer: { reported: visit }, ...REPORTED_NOTES });
  }, TEST_TIMEOUT_MS);

  it("refuses with the picked file is not on disk and leaves the floor's visit open when the notes path is missing", async () => {
    const page = await embeddedPage(KEYED_NOTES_COLLECTION);
    const { run, visit } = await waitingRun(page.client);
    const missing = join(mkdtempSync(join(tmpdir(), "floor-studio-notes-")), "missing.md");

    page.client.send({ id: "r1", type: "test.report", run, visit, outcome: "success", produced: {}, files: { notes: { picked: missing } } });

    expect(await answerAndOpenVisits(page, run)).toEqual({
      answer: `refused: notes: the picked file ${missing} is not on disk`,
      open: [visit],
    });
  }, TEST_TIMEOUT_MS);

  it("refuses with the floor's blob cap and leaves the floor's visit open when the picked notes file is one byte over the cap", async () => {
    const page = await embeddedPage(KEYED_NOTES_COLLECTION);
    const { run, visit } = await waitingRun(page.client);
    const notesFolder = mkdtempSync(join(tmpdir(), "floor-studio-notes-"));
    const bigNotes = join(notesFolder, "big.md");

    writeFileSync(bigNotes, "a".repeat(MAX_BLOB_BYTES + 1));
    page.client.send({ id: "r1", type: "test.report", run, visit, outcome: "success", produced: {}, files: { notes: { picked: bigNotes } } });
    const refused = await answerAndOpenVisits(page, run);

    rmSync(notesFolder, { recursive: true, force: true });
    expect(refused).toEqual({
      answer: `refused: the floor refused POST /blobs with 413: Payload content length greater than maximum allowed: ${MAX_BLOB_BYTES}`,
      open: [visit],
    });
  }, TEST_TIMEOUT_MS);

  it("reports notes as a blob the floor holds with the pasted text when notes is pasted", async () => {
    const page = await embeddedPage(KEYED_NOTES_COLLECTION);
    const { run, visit } = await waitingRun(page.client);

    page.client.send({ id: "r1", type: "test.report", run, visit, outcome: "success", produced: {}, files: { notes: { pasted: NOTES_TEXT } } });

    expect(await answerAndNotesBlob(page, visit)).toEqual({ answer: { reported: visit }, ...REPORTED_NOTES });
  }, TEST_TIMEOUT_MS);
});
