// A start that a tick, a settling or a service makes is held at the run store until the step of the model that routes it, so that what it carries can be asked about first.
import type { RunStore } from "@floor/store";
import { prepareStart } from "../../packages/store/src/start-line.js";
import { scheduleOfNewRun } from "../../packages/store/src/start-args.js";
import type { ReplayedFloor } from "../floor.js";

type Input = Parameters<RunStore["start"]>[0];

export class HeldStart {
  private held: Input | undefined;
  private readonly perform: RunStore["start"];

  constructor(private readonly floor: ReplayedFloor) {
    const { runs } = floor;

    this.perform = runs.start.bind(runs);

    runs.start = async (input) => {
      this.held ??= input;

      return {} as Awaited<ReturnType<RunStore["start"]>>;
    };
  }

  get isHolding(): boolean {
    return this.held !== undefined;
  }

  /** Starts a run past the hold, as one that was there before the replay's first step. */
  async startNow(input: Input) {
    return (await this.perform(input)).run;
  }

  async release() {
    if (!this.held) return undefined;
    const { run } = await this.perform(this.held);

    this.held = undefined;

    return run;
  }

  /** The subject of the held start and the schedule its run would remember, as the store works them out. */
  async carried() {
    if (!this.held) return undefined;
    const { definitions, runs } = this.floor;
    const [{ subjectKey }, schedule] = await Promise.all([prepareStart(definitions, this.held, async () => {}), scheduleOfNewRun(this.held, (runId) => runs.startOf(runId))]);

    return { subjectKey: subjectKey!, schedule };
  }
}
