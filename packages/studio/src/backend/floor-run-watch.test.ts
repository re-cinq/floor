import { afterEach, describe, expect, it, vi } from "vitest";
import { startAgentRun } from "./embedded-floor.fixtures.js";
import { vacantPort } from "../shell/vacant-port.fixtures.js";
import { cancelRun, cleanUpFloors, endedAfter, endedAfterProblemThrows, endedWatch, lineWithoutWork, postLog, postTurn, problemsAfterStateThrows, problemsOf, reportAfterRecords, reportOpenVisit, startedWatch, startTempFloor, stayQuiet, transcriptLinesOf, turnSeqsOf, UNKNOWN_RUN_ID, watching } from "./floor-run-watch.fixtures.js";

const MOST_STATES_FROM_VISIT_AND_RUN_FRAMES = 4;
const RECORD_BURST = 30;

describe("watchFloorRun", () => {
  afterEach(cleanUpFloors);

  it("reports the floor refused to show an unknown run, with no state, and ends", async () => {
    const floor = await startTempFloor();

    const outcome = await endedWatch(floor, UNKNOWN_RUN_ID);

    expect(outcome).toEqual({ problems: [`The floor refused to show run ${UNKNOWN_RUN_ID}: no such run`], states: [] });
  });

  it("reports the floor refused to show the run for a wrong token, with no state, and ends", async () => {
    const floor = await startTempFloor();
    const runId = await startAgentRun(floor);

    const outcome = await endedWatch(floor, runId, "wrong-token");

    expect(outcome).toEqual({ problems: [`The floor refused to show run ${runId}: a run is watched with the service token`], states: [] });
  });

  it("gives no state and ends on stop when nothing listens on the floor port", async () => {
    const watch = watching({ url: `http://127.0.0.1:${await vacantPort()}` }, UNKNOWN_RUN_ID);
    await stayQuiet();

    watch.stop();
    await watch.ended;

    expect(watch.states).toEqual([]);
  });

  it("reports node work is not in the line, with no visit shown, and goes on until stop when the line lacks the visit's node", async () => {
    const floor = await startTempFloor();
    const runId = await startAgentRun(floor);

    const outcome = await problemsOf(floor, runId, lineWithoutWork);

    expect(outcome).toEqual({ problems: [`Could not read run ${runId}: node work is not in the line`], visitsShown: 0 });
  });

  it("reports could not show run, not a read failure, and goes on to the settled state when onState throws the page is gone", async () => {
    const floor = await startTempFloor();
    const runId = await startAgentRun(floor);

    const outcome = await problemsAfterStateThrows(floor, runId, "the page is gone");

    expect(outcome).toEqual({ problems: [`Could not show run ${runId}: the page is gone`], lastStatus: "settled" });
  });

  it("ends anyway when onProblem throws nobody listens on the refusal of an unknown run", async () => {
    const floor = await startTempFloor();

    const outcome = await endedAfterProblemThrows(floor, UNKNOWN_RUN_ID, "nobody listens");

    expect(outcome).toEqual({ ended: "resolved" });
  });

  it("gives no state after stop when the visit is reported", async () => {
    const { floor, runId, watch } = await startedWatch();
    watch.stop();
    const statesAtStop = [...watch.states];

    await reportOpenVisit({ floor, runId });
    await stayQuiet();

    expect(watch.states).toEqual(statesAtStop);
  });

  it("gives a running state with the open work visit for a fresh run, with no change made", async () => {
    const { watch } = await startedWatch();

    expect(watch.states.at(-1)).toMatchObject({ lineId: "agent-line", status: "running", visits: [{ nodeId: "work", station: "worker" }] });
  });

  it("ends with a settled finished state when the visit is reported", async () => {
    const watch = await endedAfter(reportOpenVisit);

    expect(watch.states.at(-1)).toMatchObject({ status: "settled", ending: { outcome: "finished" } });
  });

  it("ends with a settled cancelled state when the run is cancelled", async () => {
    const watch = await endedAfter(cancelRun);

    expect(watch.states.at(-1)).toMatchObject({ status: "settled", ending: { outcome: "cancelled" } });
  });

  it("tells the visit and the same turn line a later re-read of the visit gives when a turn record is posted", async () => {
    const run = await startedWatch();
    const body = { type: "assistant", message: { content: [{ type: "text", text: "Reading the brief" }] } };

    const visitId = await postTurn(run, body);

    const reread = { visitId, line: (await transcriptLinesOf(run, visitId))[0], seq: (await turnSeqsOf(run, visitId))[0] };

    await vi.waitFor(() => expect(run.watch.turns).toEqual([reread]));
  });

  it("tells the records' own increasing seqs when two turns are posted", async () => {
    const run = await startedWatch();

    const visitId = await postTurn(run, { type: "assistant", order: 1 });
    await postTurn(run, { type: "assistant", order: 2 });

    const increasingSeqs = [...(await turnSeqsOf(run, visitId))].sort((first, second) => first - second);
    const { watch } = run;

    await vi.waitFor(() => expect(watch.turns.map(({ seq }) => seq)).toEqual(increasingSeqs));
  });

  it("tells only the turn, not the log record posted after it", async () => {
    const run = await startedWatch();

    const visitId = await postTurn(run, { type: "assistant" });
    await postLog(run, { line: "after the turn" });
    await stayQuiet();

    expect(run.watch.turns).toEqual([{ visitId, line: JSON.stringify({ type: "assistant" }), seq: (await turnSeqsOf(run, visitId))[0] }]);
  });

  it("tells no turn when one is posted after stop", async () => {
    const run = await startedWatch();
    run.watch.stop();

    await postTurn(run, { type: "assistant" });
    await stayQuiet();

    expect(run.watch.turns).toEqual([]);
  });

  it("tells the turn posted before the watch started, as the feed replays it", async () => {
    const floor = await startTempFloor();
    const runId = await startAgentRun(floor);
    const visitId = await postTurn({ floor, runId }, { type: "assistant" });

    const watch = watching(floor, runId);
    await stayQuiet();

    expect(watch.turns).toEqual([{ visitId, line: JSON.stringify({ type: "assistant" }), seq: (await turnSeqsOf({ floor }, visitId))[0] }]);
  });

  it("gives no state for 30 log records, only for the visit and run frames around them", async () => {
    const watch = await endedAfter((run) => reportAfterRecords(run, RECORD_BURST));

    expect(watch.states.length).toBeLessThanOrEqual(MOST_STATES_FROM_VISIT_AND_RUN_FRAMES);
  });
});
