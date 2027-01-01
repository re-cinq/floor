// From each rule that fires in the human-steps models to the event the replay posts for it.
import type { FloorBackend } from "../floor.js";
import { HumanReplay, type Given } from "./human-replay.js";
import { HUMAN_STATIONS, PERSON } from "./planning.js";

const NOW = new Date("2026-01-01T00:00:00Z");

export function waitingTable(backend: FloorBackend) {
  const { read, table, open } = walkSteps(backend, { routed: false });

  return { read, table: { ...table, start: () => open({ due: [], handLeft: false }) } };
}

export function eventTable(backend: FloorBackend) {
  const { read, table, open, replayed } = walkSteps(backend, { routed: false });
  const start = (humanEventDue: [string, string][]) => open({ due: humanEventDue, handLeft: false });
  const eventArrives = (event: string, decision: string) => replayed().eventArrives(event, decision);

  return { read, table: { ...table, start, "human-event-arrives": eventArrives } };
}

export function startTable(backend: FloorBackend) {
  const { read, table, open, replayed } = walkSteps(backend, { routed: true });
  const startChecker = (station: string, round: number) => replayed().startByHand("second", { nodeId: station, iteration: round });
  const startWaiting = (station: string, round: number) => replayed().startByHand(station, { nodeId: station, iteration: round });

  const start = () => open({ due: [], handLeft: true });
  const secondSucceeds = (round: number) => replayed().reportOpen("second", round, "success");
  const secondFails = (round: number) => replayed().reportOpen("second", round, "failed");

  return {
    read,
    table: {
      ...table,
      start,
      "human-person-starts-checker-by-hand": startChecker,
      "human-person-starts-waiting-node-by-hand": startWaiting,
      "second-reports-success": secondSucceeds,
      "second-reports-failed": secondFails,
    },
  };
}

function walkSteps(backend: FloorBackend, { routed }: Pick<Given, "routed">) {
  let replay: HumanReplay;


  // A person's page is the page of a human station: a report on another visit is a worker's, which the walk rules post.
  const person = (outcome: string) => async (station: string, round: number) => {
    if (HUMAN_STATIONS.has(station)) await replay.report(station, round, { outcome }, PERSON);
  };

  const approves = person("success");
  const asksForChanges = person("failed");
  const firstSucceeds = (round: number) => replay.reportOpen("first", round, "success");
  const firstFails = (round: number) => replay.reportOpen("first", round, "failed");
  const cancel = () => replay.cancel();

  const open = async ({ due, handLeft }: Pick<Given, "due" | "handLeft">) => {
    replay = await HumanReplay.open(await backend.empty(() => NOW), { due, handLeft, routed });
  };

  const table = {
    "human-person-approves": approves,
    "human-person-asks-for-changes": asksForChanges,
    "first-reports-success": firstSucceeds,
    "first-fails-and-is-tried-again": firstFails,
    "person-cancels-run": cancel,
  };

  return { read: () => replay.read(), table, open, replayed: () => replay };
}
