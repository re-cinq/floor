// Follows one floor run and hands the page a fresh TestRunState whenever a visit or the run itself changes.
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { FloorClient } from "@re-cinq/floor-client";
import type { LiveFrame } from "@re-cinq/floor-contracts";
import { floorClientOf } from "./floor-client.js";
import { withBlobSizes } from "./floor-blob-size.js";
import { dispatchOf, floorRunStateOf } from "../test-run/floor-run-state.js";
import type { TestLine } from "../test-run/test-line.js";
import type { TestRunState } from "../test-run/test-run-state.js";
import type { Dispatch, VisitState } from "../test-run/test-visit.js";

interface Watched {
  runId: string;
  line: TestLine;
  folder: string;
  copied?: VisitState[];
}

interface Heard {
  onState: (state: TestRunState) => void;
  onProblem: (message: string) => void;
  onTurn?: (turn: { visitId: string; line: string; seq: number }) => void;
}

type Watch = ReturnType<FloorClient["runs"]["watch"]>;

const FRAMES_THAT_MATTER = new Set<LiveFrame["type"]>(["visit_opened", "visit_claimed", "visit_gave_up", "visit_reported", "run_settled", "run_reopened", "caught_up"]);

export function watchFloorRun(floor: { url: string; token: string }, watched: Watched, heard: Heard): { stop: () => void; ended: Promise<void> } {
  const client = floorClientOf(floor);
  const watch = client.runs.watch(watched.runId);
  const { listener, silence } = silenceable(heard);

  return {
    stop: () => {
      silence();
      watch.stop();
    },
    ended: follow(client, watch, watched, listener),
  };
}

function silenceable(heard: Heard): { listener: Heard; silence: () => void } {
  let silenced = false;
  const listener = {
    onState: (state: TestRunState) => silenced || heard.onState(state),
    onProblem: (message: string) => silenced || heard.onProblem(message),
    onTurn: (turn: { visitId: string; line: string; seq: number }) => silenced || heard.onTurn?.(turn),
  };

  return { listener, silence: () => (silenced = true) };
}

async function follow(client: FloorClient, watch: Watch, watched: Watched, listener: Heard): Promise<void> {
  for await (const frame of watch) {
    if (frame.type === "record" && frame.record.kind === "turn") listener.onTurn?.({ visitId: frame.visitId, line: JSON.stringify(frame.record.body), seq: frame.record.seq });
    if (FRAMES_THAT_MATTER.has(frame.type)) await readAndTell(client, watched, listener);
  }

  await tellRefusal(watch, watched.runId, listener);
}

async function readAndTell(client: FloorClient, watched: Watched, listener: Heard): Promise<void> {
  const state = await readState(client, watched).catch((error: Error) => tellProblem(listener, `Could not read run ${watched.runId}: ${error.message}`));

  if (state) showState(state, watched.runId, listener);
}

function showState(state: TestRunState, runId: string, listener: Heard): void {
  try {
    listener.onState(state);
  } catch (error) {
    tellProblem(listener, `Could not show run ${runId}: ${(error as Error).message}`);
  }
}

function tellProblem(listener: Heard, message: string): void {
  try {
    listener.onProblem(message);
  } catch {
    // nobody is left to tell
  }
}

async function readState(client: FloorClient, { runId, line, folder, copied = [] }: Watched): Promise<TestRunState> {
  const [found, visits, dispatches] = await Promise.all([client.runs.get(runId), client.stationRuns.list({ run: runId }), dispatchesOf(client, runId)]);

  enforce(found, "the floor no longer has the run");

  const state = floorRunStateOf({ run: found.run, bag: found.bag, visits, line, folder, copied });

  const sized = { ...state, bag: await withBlobSizes(client, state.bag) };

  return { ...sized, visits: sized.visits.map((visit) => withDispatch(visit, dispatches.get(visit.id))) };
}

function withDispatch(visit: VisitState, dispatch: Dispatch | undefined): VisitState {
  return visit.report === null && visit.kind === "service" && dispatch ? { ...visit, dispatch } : visit;
}

async function dispatchesOf(client: FloorClient, runId: string): Promise<Map<string, Dispatch>> {
  const dispatches = new Map<string, Dispatch>();
  let since: string | undefined;

  do {
    const page = await client.events.feed({ run: runId, name: "station_run.dispatch", since });

    page.items.forEach((event) => dispatches.set((event.payload as { visitId: string }).visitId, dispatchOf(event)));

    since = page.nextCursor ?? undefined;
  } while (since);

  return dispatches;
}

async function tellRefusal(watch: Watch, runId: string, listener: Heard): Promise<void> {
  const end = await watch.ended;

  if (end.reason === "refused") tellProblem(listener, `The floor refused to show run ${runId}: ${end.detail}`);
}
