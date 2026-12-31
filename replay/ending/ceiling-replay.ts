// One replay of a run at its ceiling: the first station failed until the second has the run's 200th visit, and each step is a call of the run store followed by the floor's loop.
import type { LineBody } from "../../packages/store/src/types.js";
import { endingLines } from "./lines.js";
import { REPO, putLines, reportOnOpenRun, runLoop, walkFacts, type Harness } from "./world.js";

type StationCall = { stationRun: [string, string, number] };

export interface Given {
  visit: [[StationCall, string]];
  unattendedVisits: [string, number][];
}

export class CeilingReplay {
  private constructor(private readonly harness: Harness, private readonly runId: string, private readonly unattendedVisits: Given["unattendedVisits"]) {}

  static async open(harness: Harness, { visit, unattendedVisits }: Given): Promise<CeilingReplay> {
    const [[{ stationRun: [, , tries] }]] = visit;

    await harness.reset();
    await putLines(harness, { sample: retriedUpTo(tries) });
    const { run } = await harness.runs().start({ lineId: "sample", repo: REPO, startItems: {} });
    await runLoop(harness);

    for (let tried = 1; tried < tries; tried += 1) await reportOnOpenRun(harness, run.id, "first", "failed");
    await reportOnOpenRun(harness, run.id, "first", "success");

    return new CeilingReplay(harness, run.id, unattendedVisits);
  }

  async reportSecond(outcome: string): Promise<void> {
    await reportOnOpenRun(this.harness, this.runId, "second", outcome);
  }

  async cancel(): Promise<void> {
    const run = await this.harness.runs().get(this.runId);

    if (run!.finishedAt) return;
    await this.harness.runs().cancel(this.runId, "by hand");
    await runLoop(this.harness);
  }

  /** The model leaves out the visits of the first station and holds their number in the count. */
  async read() {
    const { run, visit } = await walkFacts(this.harness, this.runId);

    return { run, visit: visit.filter(([call]) => (call as StationCall).stationRun[1] !== "first"), unattendedVisits: this.unattendedVisits };
  }
}

/** The model's iteration_max of the retry is 1; it is wide here so that a run can reach the ceiling by retrying, and no replayed step retries. */
function retriedUpTo(iterationMax: number): LineBody {
  const sample = endingLines({}).sample!;

  return { ...sample, edges: sample.edges.map((edge) => (edge.iterationMax === undefined ? edge : { ...edge, iterationMax })) };
}
