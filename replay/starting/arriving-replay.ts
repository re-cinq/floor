// One replay of starts on a subject: a start arrives as a queued event, and the floor's loop handles it later.
import type { LineBody, Run } from "../../packages/store/src/types.js";
import { RUN, putLines, runLoop, walkFacts, type Harness } from "../ending/world.js";

const OPENED = "ticket.opened";

export class ArrivingReplay {
  private runId: string | undefined;
  private readonly arrived: string[] = [];

  private constructor(private readonly harness: Harness) {}

  static async open(harness: Harness, line: LineBody): Promise<ArrivingReplay> {
    await harness.reset();
    await putLines(harness, { sample: { ...line, start: { on: [OPENED], args: { ticket: "{ticket}" } } } });

    return new ArrivingReplay(harness);
  }

  async arrive(): Promise<void> {
    const { id } = await this.harness.events().enqueue({ name: OPENED, payload: { ticket: "one" } });

    this.arrived.push(id);
  }

  /** Handles what is queued. With the one run id of the model given to a run that has settled, no step is asked of the floor. */
  async handle(): Promise<void> {
    const held = (await this.runs()).at(0);
    const waiting = await this.pending();

    if (held?.finishedAt || waiting.length === 0) return;
    await runLoop(this.harness);
    const begun = (await this.runs()).at(0);

    this.runId = begun?.id;
  }

  async cancel(): Promise<void> {
    const open = (await this.runs()).filter((run) => run.finishedAt === null);

    await Promise.all(open.map((run) => this.harness.runs().cancel(run.id, "by hand")));
  }

  async read() {
    const [walk, held, waiting] = await Promise.all([walkFacts(this.harness, this.runId), this.runs(), this.pending()]);

    return {
      ...walk,
      run: held.map((run, index) => [index === 0 ? RUN : "unexpected", run.lineId, run.outcome === null ? "open" : { settled: run.outcome }]),
      runAbout: held.filter((run) => run.subjectKey === "ticket:one").map(() => [RUN, "one"]),
      idleRun: held.length === 0 ? [RUN] : [],
      startArrived: waiting.map(() => "one"),
    };
  }

  private async pending() {
    const events = await Promise.all(this.arrived.map((id) => this.harness.events().get(id)));

    return events.filter((event) => event!.ackedAt === null && event!.deadAt === null);
  }

  private async runs(): Promise<Run[]> {
    const { items: listed } = await this.harness.runs().list({}, { limit: 10 });

    return listed;
  }
}
