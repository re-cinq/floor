// An event starts a line with no subject: it is handled with the ack lost, or beside a second line whose start throws, and then delivered again.
import { OutsideEvents, type RunStore } from "@floor/store";
import { CLAIM_STALE_MS, type FloorEvent } from "../../packages/store/src/events.js";
import type { FloorBackend, ReplayedFloor } from "../floor.js";
import { defineLines, personLine, startedOn } from "./declared-lines.js";
import { deliver } from "./one-event.js";
import { internalKey, standingOf } from "./queue-model.js";

const NAME = "replay.subjectless";
const LINE = "a-subjectless";
const FAILING_LINE = "b-failing";

export class SubjectlessReplay {
  private floor!: ReplayedFloor;
  private clock = new Date("2026-01-01T00:00:00Z");
  private id = "";
  /** Each run the floor holds, and the name the model's step gave it. */
  private readonly named = new Map<string, string>();

  private constructor(private readonly idle: string[]) {}

  static async open(backend: FloorBackend, idle: string[]): Promise<SubjectlessReplay> {
    const replay = new SubjectlessReplay(idle);

    replay.floor = await backend.empty(() => replay.clock);
    await replay.queueStart();

    return replay;
  }

  private async queueStart(): Promise<void> {
    await defineLines(this.floor, { [LINE]: personLine(startedOn(NAME)) });
    this.id = (await this.floor.events.enqueue({ name: NAME, payload: {} })).id;
  }

  async loseAck(run: string): Promise<void> {
    await deliver(this.floor, { name: NAME, ackLost: true });
    await this.nameNewRuns(run);
  }

  async failBesideAnotherLine(run: string): Promise<void> {
    await this.floor.definitions.put("line", FAILING_LINE, personLine(startedOn(NAME)));
    const { definitions, events, runs } = this.floor;

    await deliver(this.floor, { name: NAME, outside: new OutsideEvents({ runs: failingOn(runs, FAILING_LINE), definitions, events }) });
    await this.nameNewRuns(run);
  }

  async deliverAgain(run: string): Promise<void> {
    // A name already given to a run is no run still to begin.
    if ([...this.named.values()].includes(run)) return;
    const { claimedBy, claimedAt, availableAt } = await this.event();

    if (claimedBy === null) return;
    const staleAt = (claimedAt?.getTime() ?? 0) + CLAIM_STALE_MS;

    this.clock = new Date(Math.max(this.clock.getTime(), staleAt, availableAt.getTime()) + 1);
    await deliver(this.floor, { name: NAME });
    await this.nameNewRuns(run);
  }

  async facts() {
    const [current, feed] = await Promise.all([this.event(), this.floor.events.feed({ after: "0", limit: 50 })]);
    const names = [...this.named.values()];
    const internal = feed.items.filter((event) => this.isOfNamedRun(event));
    const keys = internal.map((event) => ({ event, key: internalKey(event, this.named.get(event.runId!)!) }));

    return {
      run: names.map((name) => [name, "sample", "open"]),
      idleRun: this.idle.filter((name) => !names.includes(name)),
      ...waitingFacts(current, names),
      startedBySubjectless: names,
      runEvent: keys.map(({ key }) => key.internalAbout),
      queuedEvent: keys.map(({ event, key }) => [key, standingOf(event)]),
    };
  }

  private isOfNamedRun({ name, runId }: FloorEvent): boolean {
    return name.startsWith("internal.run.") && this.named.has(runId!);
  }

  /** Gives the run the model's step speaks of to each run the floor began in the step. */
  private async nameNewRuns(run: string): Promise<void> {
    const listed = await this.floor.runs.list({ lineId: LINE }, { limit: 10 });

    for (const { id } of listed.items.filter((begun) => !this.named.has(begun.id))) this.named.set(id, run);
  }

  private async event() {
    return (await this.floor.events.get(this.id))!;
  }
}

function waitingFacts({ ackedAt, deadAt }: FloorEvent, runNames: string[]) {
  const isUnsettled = ackedAt === null && deadAt === null;

  return {
    subjectlessStartWaits: [true].filter(() => isUnsettled && runNames.length === 0),
    subjectlessAckLost: [true].filter(() => isUnsettled && runNames.length > 0),
  };
}

/** The runs, with a start of that line failing as a database that is gone would: no refusal. */
function failingOn(runs: RunStore, lineId: string): RunStore {
  const start: RunStore["start"] = (input) => (input.lineId === lineId ? Promise.reject(new Error("the database is gone")) : runs.start(input));

  return Object.create(runs, { start: { value: start } }) as RunStore;
}
