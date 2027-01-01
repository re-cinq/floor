// What the store holds of a fanned run, said as the facts of the model.
import { itemsOf, producedValue } from "../../packages/store/src/fan-items.js";
import { foldFans } from "../../packages/assembly-lines/src/fanout.js";
import { toNodeVisit } from "../../packages/store/src/rows.js";
import { buildWalkGraph } from "../../packages/store/src/walk-graph.js";
import type { Run, Visit } from "../../packages/store/src/types.js";
import { BODY, JOIN, LINE, LINE_ID, PREP, SOURCE, START_EVENTS } from "./fan-out-lines.js";
import type { Floor, Seeded } from "./fan-out-stores.js";

export interface Reading extends Seeded {
  name: string;
  /** A run that starts near the ceiling: its model leaves out the visits of the first node, and only it can run out of visits. */
  nearCeiling: boolean;
  passedAtCancel?: number[];
}

interface Branch {
  iteration: number;
  branch: number;
}

const STATES: Record<string, string> = { success: "succeeded", failed: "failed", cancelled: "cancelled" };

export async function factsOf({ floor, runId, name, nearCeiling, passedAtCancel }: Reading) {
  const [run, visits, started] = await Promise.all([floor.runs().get(runId), floor.runs().visits(runId), branchesStarted(floor, runId)]);
  const shown = visits.filter((visit) => !(nearCeiling && visit.nodeId === PREP));
  const termOf = (visit: Visit) => visitTerm(name, visit);
  const passes = await bodyPasses(floor, visits, passedAtCancel);
  const ranOut = run!.reason?.includes("maxNodes") === true && started.length > 0;
  const rounds = [...new Set(started.map((branch) => branch.iteration))];

  return {
    run: [[name, LINE_ID, standing(run!)]],
    visit: shown.map((visit) => [termOf(visit), stateOf(visit)]),
    fanoutItem: shown.filter((visit) => visit.branch !== null).map((visit) => [termOf(visit), entryOf(visit)]),
    producedItem: shown.flatMap((visit) => Object.keys(visit.report?.produced ?? {}).map((produced) => [termOf(visit), produced])),
    fanoutFresh: listsWaiting(name, run!, visits),
    fanoutList: listOf(visits).map((list) => [name, list]),
    fanoutRegion: rounds.map((iteration) => [name, BODY, iteration, new Set(started.filter((branch) => branch.iteration === iteration).map((branch) => branch.branch)).size]),
    fanoutFolded: (ranOut ? [] : passes.folded).map((pass) => [name, BODY, pass.iteration, STATES[pass.outcome!]]),
    fanoutEmptyPass: passes.empty.map((pass) => [name, BODY, pass.iteration]),
    fanoutCollected: shown.filter((visit) => visit.nodeId === JOIN).map((visit) => [termOf(visit), collected(name, visit)]),
    // Only a run near the ceiling can hit it, and only the other starts hold a visit opened by hand.
    ...(nearCeiling ? { fanoutCeilingHit: ranOut ? [name] : [] } : { openedByHand: shown.filter((visit) => visit.requestedBy).map(termOf) }),
  };
}

/** The place in the list of the entry the branch was given: its item need reads "entry-<place>". */
function entryOf({ brief }: Visit) {
  const entry = brief.needs.item!;

  return Number(entry.replace("entry-", ""));
}

function standing(run: Run) {
  return run.outcome === null ? "open" : { settled: run.outcome };
}

function stateOf(visit: Visit) {
  return visit.report === null ? "open" : STATES[visit.report.outcome];
}

function visitTerm(run: string, visit: Visit) {
  if (visit.branch !== null) return { branchRun: [run, visit.nodeId, visit.iteration, visit.branch + 1] };

  return { stationRun: [run, visit.nodeId, visit.iteration] };
}

/** The branches the start events name, whether or not their visits opened. */
async function branchesStarted(floor: Floor, runId: string): Promise<Branch[]> {
  const events = await floor.events().listByRun(runId);
  const starts = events.filter((event) => START_EVENTS.includes(event.name)).map((event) => event.payload as Partial<Branch>);

  return starts.filter((start): start is Branch => start.branch !== undefined);
}

/** A list the walk has not yet arrived at the body for: the run is open and nothing was opened after the source succeeded with it. */
function listsWaiting(name: string, run: Run, visits: Visit[]) {
  const last = visits.at(-1);
  const isWaiting = run.outcome === null && last?.nodeId === SOURCE && last.report?.outcome === "success";

  return isWaiting ? [name] : [];
}

function listOf(visits: Visit[]) {
  const newest = visits.findLast((visit) => visit.nodeId === SOURCE && visit.report?.outcome === "success");
  const listed = newest && producedValue(newest, "sections");

  if (listed === undefined) return [];
  if (!listed.startsWith("[")) return ["notAnArray"];
  const strings = itemsOf(listed).length;

  return [{ listOf: [strings, (JSON.parse(listed) as unknown[]).length - strings] }];
}

/** The floor stores no fold: these are the visits of the body its own walk routes on, one for each round all of whose branches reported and one for each empty list. */
async function bodyPasses(floor: Floor, visits: Visit[], passedAtCancel?: number[]) {
  const graph = await buildWalkGraph(floor.definitions(), LINE_ID, LINE);
  const walked = visits.map((visit) => toNodeVisit(visit, new Map([[SOURCE, "sections"]])));
  const passes = foldFans(graph, walked).filter((visit) => visit.nodeId === BODY && (passedAtCancel?.includes(visit.iteration) ?? true));
  const branched = (iteration: number) => visits.filter((visit) => visit.nodeId === BODY && visit.iteration === iteration);

  return {
    folded: passes.filter(({ iteration }) => branched(iteration).length > 0 && branched(iteration).every((visit) => visit.report !== null)),
    empty: passes.filter(({ iteration }) => branched(iteration).length === 0),
  };
}

function collected(run: string, visit: Visit) {
  const { needs } = visit.brief;
  const summaries = JSON.parse(needs.summaries!) as string[];
  const terms = summaries.map((summary) => summary.split(" ").map(Number) as [number, number]);

  return terms.reduceRight<unknown>((later, [iteration, branch]) => ({ collectedThen: [{ branchRun: [run, BODY, iteration, branch] }, later] }), "nothing");
}
