// From each rule that fires from the starts of walk.maude, ceiling.maude and by-hand.maude to the step of the replay that does it.
import type { Report } from "../../packages/store/src/types.js";
import { FanOutReplay, type BranchTerm } from "./fan-out-replay.js";
import type { SourceStart } from "./fan-out-lines.js";
import type { FanOutBackend } from "./fan-out-stores.js";

const LONGEST_LIST = 3;

type SourceTerm = { stationRun: [string, string, number] };

const listed = (strings: number, others: number) => JSON.stringify([...Array.from({ length: strings }, (unused, index) => `entry-${index + 1}`), ...Array.from({ length: others }, (unused, index) => index)]);

export function fanOutTable(backend: FanOutBackend, { nearCeiling }: { nearCeiling: boolean }) {
  let replay: FanOutReplay;

  const open = async (run: [string][], source: SourceStart) => {
    replay = await FanOutReplay.open(backend, { name: run[0]![0], source, nearCeiling, bodyByHand: false });
  };

  const start = (run: [string][], visit: [SourceTerm, string][], openedByHand: SourceTerm[]) => open(run, { iteration: openIteration(visit), afterRound: openedByHand.length > 0 });

  // No start near the ceiling has a visit opened by hand, and the start may only ask for facts of its starts.
  const startNearCeiling = (run: [string][], visit: [SourceTerm, string][]) => open(run, { iteration: openIteration(visit), afterRound: false });

  const cancel = () => replay.cancel();
  const redeliver = (call: BranchTerm) => replay.redeliver(call);

  return {
    read: () => replay.read(),
    table: {
      start: nearCeiling ? startNearCeiling : start,
      ...sourceSteps(() => replay),
      ...branchSteps(() => replay),
      "person-cancels-run": cancel,
      // A run near the ceiling walks no redelivery.
      ...(!nearCeiling && { "fan-out-branch-start-is-redelivered": redeliver }),
    },
  };
}

function sourceSteps(replay: () => FanOutReplay) {
  const reports = (written: Report) => (round: number) => replay().sourceReports(round, written);
  const lists = (sections: string) => reports({ outcome: "success", produced: { sections } });
  const entries = { two: lists(listed(2, 1)), three: lists(listed(LONGEST_LIST, 0)), none: lists("no list") };
  const failed = reports({ outcome: "failed" });
  const unlisted = reports({ outcome: "success" });

  return {
    "fan-out-source-lists-two-entries": entries.two,
    "fan-out-source-lists-three-entries": entries.three,
    "fan-out-source-lists-nothing": entries.none,
    "fan-out-source-reports-failed": failed,
    "fan-out-source-reports-without-list": unlisted,
  };
}

function branchSteps(replay: () => FanOutReplay) {
  const succeeds = (round: number, branch: number) => replay().branchReports({ round, branch }, { outcome: "success", produced: { summary: `${round} ${branch}` } });
  const fails = (round: number, branch: number) => replay().branchReports({ round, branch }, { outcome: "failed" });

  return { "fan-out-branch-reports-success": succeeds, "fan-out-branch-reports-failed": fails };
}

/** The start on whose settled run a person may start the body by hand: it walks no redelivery. */
export function fanOutByHandTable(backend: FanOutBackend) {
  let replay: FanOutReplay;

  const start = async (run: [string][], visit: [SourceTerm, string][], fanoutHandLeft: [string][]) => {
    replay = await FanOutReplay.open(backend, { name: run[0]![0], source: { iteration: openIteration(visit), afterRound: false }, nearCeiling: false, bodyByHand: fanoutHandLeft.length > 0 });
  };

  const cancel = () => replay.cancel();
  const startBody = () => replay.startBodyByHand();

  return {
    read: () => replay.read(),
    table: {
      start,
      ...sourceSteps(() => replay),
      ...branchSteps(() => replay),
      "person-cancels-run": cancel,
      "fan-out-person-starts-body-by-hand": startBody,
    },
  };
}

/** The open visit of the source a start holds. */
function openIteration(visit: [SourceTerm, string][]): number {
  const [iteration] = visit.filter(([, state]) => state === "open").map(([term]) => term.stationRun[2]);

  return iteration!;
}
