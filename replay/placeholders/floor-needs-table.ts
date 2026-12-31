// From each rule that fires in floor-needs.maude to the call that does that step. The model says that the node opens; what the visit is given under the need is asked here, after the open.
import { enforce } from "@re-cinq/floor-assembly-lines";
import type { LineBody, StationBody } from "../../packages/store/src/types.js";
import { REPO, RUN, callOf, openVisitAt, runLoop, stateOf, type Harness } from "../ending/world.js";

const ERROR = "lint failed";

const LINE: LineBody = {
  entry: "retrier",
  exit: "done",
  args: {},
  nodes: [{ id: "retrier", station: "retrier" }, { id: "done" }],
  edges: [
    { from: "retrier", to: "done", on: "success" },
    { from: "retrier", to: "retrier", on: "failed" },
  ],
};

const AGENT = { settings: { prompt: "Try it.", image: "img:1", timeoutMinutes: 20 } };

const retrierNeeding = (need: string): StationBody => ({ kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [{ name: need, kind: "value" }], produces: [] });

export function floorNeedsTable(harness: Harness, need: string) {
  let runId: string;
  let due: [string, string][];

  const start = async (visit: unknown[], nodeDue: [string, string][]) => {
    await harness.reset();
    await putLine(harness, need);
    due = nodeDue;
    runId = (await harness.runs().start({ lineId: "retrying", repo: REPO, startItems: {} })).run.id;

    if (visit.length > 0) await failFirstVisit(harness, runId);
  };

  const cancel = () => harness.runs().cancel(runId, "no longer needed");

  const openNode = async (run: string) => {
    await runLoop(harness);
    const opened = await openVisitAt(harness, runId, "retrier");

    if (!opened) return;
    due = due.filter(([waiting]) => waiting !== run);
    const { needs } = opened.brief;
    const filled = opened.iteration === 1 ? undefined : ERROR;

    enforce(needs[need] === filled, `visit ${opened.iteration} was given ${JSON.stringify(needs)} and no ${need} of ${JSON.stringify(filled)}`);
  };

  const read = async () => {
    const [run, visits] = await Promise.all([harness.runs().get(runId), harness.runs().visits(runId)]);

    return {
      run: [[RUN, run!.lineId, stateOf(run!)]],
      visit: visits.map((visit) => [callOf(visit), visit.report === null ? "open" : "failed"]),
      nodeDue: due,
    };
  };

  return { read, table: { start, "person-cancels-run": cancel, "placeholder-walk-opens-node": openNode } };
}

async function putLine(harness: Harness, need: string): Promise<void> {
  const definitions = harness.definitions();

  await definitions.put("agent_definition", "drafter", AGENT);
  await definitions.put("station", "retrier", retrierNeeding(need));
  await definitions.put("line", "retrying", LINE);
}

async function failFirstVisit(harness: Harness, runId: string): Promise<void> {
  await runLoop(harness);
  const first = await openVisitAt(harness, runId, "retrier");

  enforce(first, "the first visit of the retrier did not open");
  await harness.runs().report(first.id, { outcome: "failed", error: ERROR });
}
