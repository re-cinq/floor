// What the store holds of the starts and their runs, said as the facts of the starting models.
import type { Run, Visit } from "../../packages/store/src/types.js";
import { refusedFacts } from "../dispatch/stop-facts.js";
import { APP_REPO, SETTLED, type Ask } from "./doors-lines.js";
import type { DoorsReplay } from "./doors-replay.js";

const STANDINGS: Record<string, string> = { success: "succeeded", failed: "failed", cancelled: "cancelled" };

const SUBJECTS = new Set(["ticket:one", `target:${APP_REPO}@main`]);

const FAULTS: [string, string][] = [
  ["must name its repo", "noRepo"],
  ["ends a run", "badEntry"],
  ["no node", "badEntry"],
  ["is not a version of line", "notAVersion"],
  ["which the line does not declare", "templateArgUndeclared"],
];

interface Held {
  name: string;
  run: Run;
  visits: Visit[];
}

/** The version a run executes is the latest one at its start, or an earlier one. */
const versionOf = (replay: DoorsReplay, run: Run) => (run.lineHash === replay.latestAt.get(run.id) ? "latest" : "earlier");

export async function doorFacts(replay: DoorsReplay) {
  const held = await heldRuns(replay);
  const begun = held.filter(({ run }) => replay.latestAt.has(run.id));
  const followers = held.filter(({ run }) => startedBySettling(run));
  const { definitions } = replay.floor;
  const listening = await definitions.linesStartedBy(SETTLED);

  return {
    ...walkFacts(held),
    runRepo: held.filter(({ name }) => replay.began.some(([began]) => began === name) || replay.openBefore.includes(name)).map(({ name, run }) => [name, repoOf(run)]),
    idleRun: replay.idle,
    startAsked: held.some(({ run }) => run.finishedAt !== null) ? [] : replay.pending,
    startBegan: replay.began,
    runVersion: begun.map(({ name, run }) => [name, versionOf(replay, run)]),
    latestAtStart: begun.map(({ name }) => [name, "latest"]),
    startJoined: replay.joined,
    startRefused: replay.refused.map(({ door, ask, said }): [string, Ask, unknown] => [door, ask, faultOf(said)]),
    startItemKept: held.filter(({ run }) => "note" in run.startItems).map(({ name }) => name),
    startsOnSettling: listening.map((line) => line.id),
    settlingHeard: followers.map(({ run }) => [nameOfRef(replay, run), run.lineId]),
    startedOnSettling: followers.map(({ name, run }) => [name, nameOfRef(replay, run)]),
  };
}

const startedBySettling = ({ startItems }: Run) => "about" in startItems && startItems.about!.by === SETTLED;

function faultOf(said: string) {
  const namedArgs = said.match(/startItems\.\w+:/g);

  if (namedArgs) return { argsNamed: namedArgs.length };

  return FAULTS.find(([words]) => said.includes(words))?.[1] ?? said;
}

async function heldRuns({ floor, names }: DoorsReplay): Promise<Held[]> {
  const { items: listed } = await floor.runs.list({}, { limit: 10 });

  return Promise.all(listed.map(async (run) => ({ name: names.get(run.id) ?? "unexpected", run, visits: await floor.runs.visits(run.id) })));
}

function repoOf({ repo }: Run) {
  if (repo === null) return "none";

  return repo === APP_REPO ? "app" : repo;
}

function walkFacts(held: Held[]) {
  const perVisit = held.flatMap(({ name, visits }) => visits.map((visit) => ({ visit, call: { stationRun: [name, visit.nodeId, visit.iteration] } })));

  return {
    run: held.map(({ name, run }) => [name, run.lineId, stateOf(run)]),
    runAbout: held.filter(({ run }) => run.subjectKey !== null).map(({ name, run }) => [name, SUBJECTS.has(run.subjectKey!) ? "one" : run.subjectKey]),
    visit: perVisit.map(({ visit, call }) => [call, visit.report === null ? "open" : STANDINGS[visit.report.outcome]]),
    producedItem: perVisit.filter(({ visit }) => "draft" in (visit.report?.produced ?? {})).map(({ call }) => [call, "draft"]),
    runRefused: held.flatMap(({ name, run }) => refusedFacts(name, run).runRefused),
  };
}

function nameOfRef({ names }: DoorsReplay, { startItems }: Run) {
  const about = startItems.about!;

  return names.get(about.ref) ?? "unexpected";
}

function stateOf({ outcome }: Run) {
  if (outcome === null) return "open";

  return { settled: outcome === "iteration_max" ? "iterationMax" : outcome };
}
