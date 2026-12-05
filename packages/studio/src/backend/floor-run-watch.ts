// Follows one floor run and hands the page a fresh TestRunState whenever a visit or the run itself changes.
import { enforce } from "@re-cinq/floor-assembly-lines";
import { createFloorClient, serviceToken, type FloorClient } from "@re-cinq/floor-client";
import type { LiveFrame } from "@re-cinq/floor-contracts";
import { floorRunStateOf } from "../test-run/floor-run-state.js";
import type { TestLine } from "../test-run/test-line.js";
import type { TestRunState } from "../test-run/test-run-state.js";

interface Watched {
  runId: string;
  line: TestLine;
  folder: string;
}

interface Heard {
  onState: (state: TestRunState) => void;
  onProblem: (message: string) => void;
}

type Watch = ReturnType<FloorClient["runs"]["watch"]>;

const FRAMES_THAT_MATTER = new Set<LiveFrame["type"]>(["visit_opened", "visit_reported", "run_settled", "run_reopened", "caught_up"]);

export function watchFloorRun(floor: { url: string; token: string }, watched: Watched, heard: Heard): { stop: () => void; ended: Promise<void> } {
  const client = createFloorClient({ url: floor.url, token: serviceToken(floor.token) });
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
  };

  return { listener, silence: () => (silenced = true) };
}

async function follow(client: FloorClient, watch: Watch, watched: Watched, listener: Heard): Promise<void> {
  for await (const frame of watch) {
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

async function readState(client: FloorClient, { runId, line, folder }: Watched): Promise<TestRunState> {
  const [found, visits] = await Promise.all([client.runs.get(runId), client.stationRuns.list({ run: runId })]);

  enforce(found, "the floor no longer has the run");

  return floorRunStateOf({ run: found.run, bag: found.bag, visits, line, folder });
}

async function tellRefusal(watch: Watch, runId: string, listener: Heard): Promise<void> {
  const end = await watch.ended;

  if (end.reason === "refused") tellProblem(listener, `The floor refused to show run ${runId}: ${end.detail}`);
}
