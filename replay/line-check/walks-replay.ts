// One replay of a shape: its line is put through the route, its run is a call of the run store, and every report is followed by the floor's loop.
import { tickDispatcherUntilIdle } from "../../apps/api/src/test-fixtures.js";
import { HTTP_CREATED } from "../../apps/api/src/http-status.js";
import { RUN, REPO, callOf, stateOf } from "../ending/world.js";
import { emptyFloor, postLine, type FloorBackend, type ReplayedFloor } from "./floor.js";
import { LINES, STATIONS } from "./shapes.js";
import type { Visit } from "../../packages/store/src/types.js";
import { refusedFacts } from "../dispatch/stop-facts.js";

const AGENT = { settings: { prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };

const STANDINGS: Record<string, string> = { success: "succeeded", failed: "failed", cancelled: "cancelled" };

export type Waiting = [string, string][];

export class WalksReplay {
  private runId?: string;

  private constructor(private readonly floor: ReplayedFloor, private waiting: Waiting) {}

  /** A line the route refuses is stored all the same, as one stored before the check refused it. */
  static async open(backend: FloorBackend, waiting: Waiting): Promise<WalksReplay> {
    const line = waiting[0]![1];
    const floor = await floorWithStations(backend);
    const { definitions } = floor.deps;
    const { status } = await postLine(floor, line, LINES[line]!);

    if (status !== HTTP_CREATED) await definitions.put("line", line, LINES[line]!);

    return new WalksReplay(floor, waiting);
  }

  async startRun(run: string, line: string): Promise<void> {
    const { runs } = this.floor.deps;
    const started = await runs.start({ lineId: line, repo: REPO, startItems: {} });

    this.runId = started.run.id;
    this.waiting = this.waiting.filter(([held]) => held !== run);
    await tickDispatcherUntilIdle(this.floor.deps);
  }

  async report(station: string, round: number, outcome: string): Promise<void> {
    const { runs } = this.floor.deps;
    const [run, visits] = await Promise.all([runs.get(this.runId!), runs.visits(this.runId!)]);
    const visit = visits.find((held) => held.nodeId === station && held.iteration === round);

    // A cancel leaves its visits open, and the store writes a late report on one (runs:E10), which these rules do not allow.
    if (!visit || (run!.finishedAt && !visit.report)) return;
    const produced: Record<string, string> = station === "checkMaker" && outcome === "success" ? { draft: "text" } : {};

    await runs.report(visit.id, { outcome, produced });
    await tickDispatcherUntilIdle(this.floor.deps);
  }

  async cancel(): Promise<void> {
    const { runs } = this.floor.deps;
    const run = await runs.get(this.runId!);

    if (run!.finishedAt) return;
    await runs.cancel(this.runId!, "by hand");
    await tickDispatcherUntilIdle(this.floor.deps);
  }

  async read() {
    const { runs } = this.floor.deps;
    const run = this.runId ? await runs.get(this.runId) : null;
    const visits = this.runId ? await runs.visits(this.runId) : [];

    return {
      lineStartLeft: this.waiting,
      ...(run ? refusedFacts(RUN, run) : { runRefused: [] }),
      run: run ? [[RUN, run.lineId, stateOf(run)]] : [],
      visit: visits.map((visit) => [callOf(visit), standingOf(visit)]),
      producedItem: visits.filter(producedDraft).map((visit) => [callOf(visit), "draft"]),
    };
  }
}

/** Whether the route takes the line of that shape, on a floor of its own. */
export async function routeAccepts(backend: FloorBackend, line: string): Promise<boolean> {
  const floor = await floorWithStations(backend);
  const { status } = await postLine(floor, line, LINES[line]!);

  return status === HTTP_CREATED;
}

async function floorWithStations(backend: FloorBackend): Promise<ReplayedFloor> {
  const floor = await emptyFloor(backend);
  const { definitions } = floor.deps;

  await definitions.put("agent_definition", "drafter", AGENT);
  await Promise.all(Object.entries(STATIONS).map(([name, body]) => definitions.put("station", name, body)));

  return floor;
}

const standingOf = ({ report }: Visit) => (report === null ? "open" : STANDINGS[report.outcome]);

const producedDraft = ({ report }: Visit) => "draft" in (report?.produced ?? {});
