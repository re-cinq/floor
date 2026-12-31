import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { VisitView } from "@re-cinq/floor-client";
import { describe, expect, it } from "vitest";
import { answerActionsOf } from "../test-run/stand-in-actions.js";
import type { TestLine } from "../test-run/test-line.js";
import { GIVEN_TEXT_LIMIT, TRANSCRIPT_LIMIT } from "../test-run/visit-detail.js";
import { useAgentsRig } from "./embedded-agents.fixtures.js";
import { readFloorVisitDetail } from "./floor-visit-detail.js";
import { turnSeqsOf } from "./floor-run-watch.fixtures.js";
import { accessOf,AGENT_TEST_LINE, MISSING_REF, NOTE, NOTES_TEST_LINE, READING_STATION, READING_TEST_LINE, reportSuccess, startCountingRelay, startReadingRun, startVisitProducingNotes, startReadingRunWith, startStreamedAgentVisit, stdoutLinesOf } from "./floor-visit-detail.fixtures.js";

const UNKNOWN_VISIT = "00000000-0000-4000-8000-000000000000";
const SMALL_DOC = "the spec";
const noteGiven = { name: "note", kind: "value", ref: NOTE, size: Buffer.byteLength(NOTE) };

describe("readFloorVisitDetail", () => {
  const rig = useAgentsRig();

  const detailOf = ({ runId, id }: VisitView, line: TestLine = READING_TEST_LINE) => readFloorVisitDetail(accessOf(rig.floor), { runId, visitId: id, line });

  it("rejects with the run has no visit when the floor has no such visit id", async () => {
    const { visit } = await startReadingRunWith(rig.floor, Buffer.from(SMALL_DOC));

    await expect(detailOf({ ...visit, id: UNKNOWN_VISIT })).rejects.toThrow(`the run has no visit ${UNKNOWN_VISIT}`);
  });

  it("rejects with the run has no visit when the visit belongs to another run", async () => {
    const { visit: first } = await startReadingRunWith(rig.floor, Buffer.from(SMALL_DOC));
    const { visit: other } = await startReadingRunWith(rig.floor, Buffer.from(SMALL_DOC));

    await expect(detailOf({ ...other, runId: first.runId })).rejects.toThrow(`the run has no visit ${other.id}`);
  });

  it("rejects with the floor's 401 when the service token is wrong", async () => {
    const { visit } = await startReadingRunWith(rig.floor, Buffer.from(SMALL_DOC));

    await expect(readFloorVisitDetail({ ...accessOf(rig.floor), token: "wrong-token" }, { runId: visit.runId, visitId: visit.id, line: READING_TEST_LINE })).rejects.toThrow(
      `the floor refused GET /station-runs/${visit.id} with 401: missing or invalid bearer token`,
    );
  });

  it("marks the doc missing and keeps the note when the floor has no blob for its ref", async () => {
    const visit = await startReadingRun(rig.floor, MISSING_REF);

    expect(await detailOf(visit)).toEqual({
      visit: visit.id,
      given: [noteGiven, { name: "doc", kind: "file", ref: MISSING_REF, missing: true }],
      answerActions: answerActionsOf(READING_TEST_LINE, "work"),
    });
  });

  it("cuts the doc text at the limit and keeps the full size when the file is 10 bytes over", async () => {
    const { visit, docRef } = await startReadingRunWith(rig.floor, Buffer.from("a".repeat(GIVEN_TEXT_LIMIT + 10)));

    const { given } = await detailOf(visit);

    expect(given).toEqual([noteGiven, { name: "doc", kind: "file", ref: docRef, text: "a".repeat(GIVEN_TEXT_LIMIT), size: GIVEN_TEXT_LIMIT + 10, cut: true }]);
  });

  it("marks the doc binary and gives no text when the file holds a zero byte", async () => {
    const { visit, docRef } = await startReadingRunWith(rig.floor, Buffer.from([1, 0, 2, 255]));

    const { given } = await detailOf(visit);

    expect(given).toEqual([noteGiven, { name: "doc", kind: "file", ref: docRef, size: 4, binary: true }]);
  });

  it("gives the note, the doc text and the answer actions when the service visit is open", async () => {
    const { visit, docRef } = await startReadingRunWith(rig.floor, Buffer.from(SMALL_DOC));

    expect(await detailOf(visit)).toEqual({
      visit: visit.id,
      given: [noteGiven, { name: "doc", kind: "file", ref: docRef, text: SMALL_DOC, size: Buffer.byteLength(SMALL_DOC) }],
      answerActions: answerActionsOf(READING_TEST_LINE, "work"),
    });
  });

  it("lists the declared doc before the note, shown as a value, when the station no longer declares the note", async () => {
    const { visit, docRef } = await startReadingRunWith(rig.floor, Buffer.from(SMALL_DOC));
    const docOnlyLine: TestLine = { ...READING_TEST_LINE, stations: new Map([[READING_STATION.id, { ...READING_STATION, needs: [{ name: "doc", kind: "file" }] }]]) };

    const { given } = await detailOf(visit, docOnlyLine);

    expect(given).toEqual([{ name: "doc", kind: "file", ref: docRef, text: SMALL_DOC, size: Buffer.byteLength(SMALL_DOC) }, noteGiven]);
  });

  it("names done as next when the visit reported success", async () => {
    const { visit } = await startReadingRunWith(rig.floor, Buffer.from(SMALL_DOC));
    await reportSuccess(rig.floor, visit);

    expect(await detailOf(visit)).toMatchObject({ visit: visit.id, next: "done" });
  });

  it("gives the text of the produced file notes when the agent visit stored it", async () => {
    const { visit, notesRef } = await startVisitProducingNotes(rig.floor, "# Notes\nTide table fixed.");

    const { produced } = await detailOf(visit, NOTES_TEST_LINE);

    expect(produced).toEqual([{ name: "notes", found: true, ref: notesRef, text: "# Notes\nTide table fixed.", size: 25 }]);
  });

  it.each([
    { isOnDisk: true, caseName: "carries the absolute path of notes.md in the visit folder when that file exists there" },
    { isOnDisk: false, caseName: "carries no path when the visit folder holds no notes.md" },
  ])("the produced file $caseName", async ({ isOnDisk }) => {
    const { visit, notesRef } = await startVisitProducingNotes(rig.floor, "# Notes\nTide table fixed.");
    const runFolder = await mkdtemp(join(tmpdir(), "visit-detail-"));
    const notesPath = join(runFolder, visit.id, "notes.md");

    if (isOnDisk) {
      await mkdir(dirname(notesPath), { recursive: true });
      await writeFile(notesPath, "# Notes\nTide table fixed.");
    }

    const { produced } = await readFloorVisitDetail(accessOf(rig.floor), { runId: visit.runId, visitId: visit.id, line: NOTES_TEST_LINE, runFolder }).finally(() => rm(runFolder, { recursive: true, force: true }));

    expect(produced).toEqual([{ name: "notes", found: true, ref: notesRef, text: "# Notes\nTide table fixed.", size: 25, ...(isOnDisk && { path: notesPath }) }]);
  });

  it("gives the transcript in order when the agent visit streamed three lines", async () => {
    const streamed = [{ type: "system", subtype: "init" }, { type: "assistant", message: { content: "reading the diff" } }, { type: "user", message: { content: "ok" } }];
    const visit = await startStreamedAgentVisit(rig.floor, streamed);

    const { transcript } = await detailOf(visit, AGENT_TEST_LINE);

    expect(transcript).toEqual(stdoutLinesOf(streamed));
  });

  it("gives no prompt when the agent visit logged no prompt record", async () => {
    const visit = await startStreamedAgentVisit(rig.floor, [{ type: "assistant", message: { content: "reading the diff" } }]);

    const detail = await detailOf(visit, AGENT_TEST_LINE);

    expect(detail.prompt).toBeUndefined();
  });

  it("gives the prompt Write the draft when the agent visit logged that prompt record", async () => {
    const visit = await startStreamedAgentVisit(rig.floor, [{ kind: "prompt", text: "Write the draft" }, { type: "assistant", message: { content: "reading the diff" } }]);

    const detail = await detailOf(visit, AGENT_TEST_LINE);

    expect(detail.prompt).toBe("Write the draft");
  });

  it("marks the prompt cut when the agent visit logged a prompt record with cut true", async () => {
    const visit = await startStreamedAgentVisit(rig.floor, [{ kind: "prompt", text: "Write the", cut: true }]);

    const detail = await detailOf(visit, AGENT_TEST_LINE);

    expect(detail).toMatchObject({ prompt: "Write the", promptCut: true });
  });

  it("ends the transcript with the result line of 1 turn, 8400 ms and $0.0421 when the agent visit streamed its result", async () => {
    const resultLine = { type: "result", result: "done", is_error: false, num_turns: 1, duration_ms: 8400, total_cost_usd: 0.0421 };
    const visit = await startStreamedAgentVisit(rig.floor, [{ type: "assistant", message: { content: "reading the diff" } }, resultLine]);

    const { transcript } = await detailOf(visit, AGENT_TEST_LINE);

    expect(JSON.parse(transcript?.at(-1)?.text ?? "null")).toMatchObject(resultLine);
  });

  it("opens with the normal turn, both oversized turns and the first 8,192 characters of the result when three events are over 64 KiB", async () => {
    const reading = { type: "assistant", message: { content: "reading the diff" } };
    const longText = "a".repeat(70_000);
    const longTurns = [{ type: "assistant", message: { content: longText } }, { type: "item.completed", item: { id: "item_1", type: "command_execution", aggregated_output: longText } }];
    const resultLine = { type: "result", result: longText, is_error: false, num_turns: 3, duration_ms: 8400, total_cost_usd: 1.5 };
    const visit = await startStreamedAgentVisit(rig.floor, [reading, ...longTurns, resultLine]);

    const { transcript } = await detailOf(visit, AGENT_TEST_LINE);

    expect(transcript?.map(({ text }) => JSON.parse(text) as unknown)).toMatchObject([reading, { type: "assistant" }, { type: "item.completed" }, { type: "result", result: "a".repeat(8192) }]);
  });

  it("gives all 120 lines in order when the stream spans three record pages of 50", async () => {
    const streamed = [...Array(120).keys()].map((turn) => ({ turn, type: "assistant" }));
    const visit = await startStreamedAgentVisit(rig.floor, streamed);

    const { transcript } = await detailOf(visit, AGENT_TEST_LINE);

    expect(transcript).toEqual(stdoutLinesOf(streamed));
  });

  it("asks for 7 turn pages and cuts the transcript at 346 lines when 420 lines of 3030 bytes stream past the limit", async () => {
    const line = { type: "assistant", text: "x".repeat(3000) };
    const visit = await startStreamedAgentVisit(rig.floor, Array.from({ length: 420 }, () => line));
    const relay = await startCountingRelay(rig.floor.url);

    const { transcript, transcriptCut } = await readFloorVisitDetail({ ...accessOf(rig.floor), url: relay.url }, { runId: visit.runId, visitId: visit.id, line: AGENT_TEST_LINE }).finally(relay.stop);

    expect({ turnPageReads: relay.turnPageReads(), kept: transcript?.length, transcriptCut }).toEqual({ turnPageReads: 7, kept: 346, transcriptCut: true });
  });

  it.each([
    { turns: 3, caseName: "the seq of the newest turn record when the agent visit streamed 3 turns" },
    { turns: 0, caseName: "0 when the agent visit streamed no turns" },
  ])("gives lastTurnSeq $caseName", async ({ turns }) => {
    const visit = await startStreamedAgentVisit(rig.floor, [...Array(turns).keys()].map((turn) => ({ type: "assistant", turn })));
    const turnSeqs = await turnSeqsOf(rig, visit.id);

    const { lastTurnSeq } = await detailOf(visit, AGENT_TEST_LINE);

    expect(lastTurnSeq).toBe(turnSeqs.at(-1) ?? 0);
  });

  it("cuts the transcript and marks it cut when the stream passes the transcript limit", async () => {
    const line = { type: "assistant", text: "x".repeat(60_000) };
    const fitting = Math.floor(TRANSCRIPT_LIMIT / Buffer.byteLength(JSON.stringify(line)));
    const visit = await startStreamedAgentVisit(rig.floor, Array.from({ length: fitting + 1 }, () => line));

    const { transcript, transcriptCut } = await detailOf(visit, AGENT_TEST_LINE);

    expect({ kept: transcript?.length, transcriptCut }).toEqual({ kept: fitting, transcriptCut: true });
  });
});
