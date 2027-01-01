// One replay of remembering.maude: the floor, the start it holds, and the names the model gives its runs.
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { HeldStart } from "./held-start.js";
import { NIGHTLY, START, bodyOf, isCadence, isUnsettled, momentOf, standingOf } from "./puts-ticks.js";
import { defineRememberingLines } from "./remembering-lines.js";
import { RememberingTicks } from "./remembering-ticks.js";

const HOURS_6_MS = 21_600_000;
const TARGET = { target: { kind: "git", ref: "o/r@main", by: "start" } } as const;

export interface Given {
  run: [string, string, unknown][];
  idleRun: string[];
  schedule: [string, string][];
  settledStartLeft: string[];
}

export class RememberingReplay {
  readonly ticks: RememberingTicks;
  private readonly held: HeldStart;
  private readonly named = new Map<string, string>();
  private readonly idle: string[];
  /** The runs whose settling the model says may still start a line. */
  private readonly mayStart: string[];

  private constructor(
    private readonly floor: ReplayedFloor,
    given: Given,
  ) {
    this.held = new HeldStart(floor);
    this.ticks = new RememberingTicks(floor, this.held, START);
    this.idle = [...given.idleRun];
    this.mayStart = given.settledStartLeft;
  }

  static async open(backend: FloorBackend, given: Given): Promise<RememberingReplay> {
    let clock = () => START;
    const floor = await backend.empty(() => clock());

    await defineRememberingLines(floor);
    const replay = new RememberingReplay(floor, given);

    clock = () => replay.ticks.now();
    for (const [name] of given.run) await replay.settleScheduledRun(name);
    if (given.schedule.length > 0) await replay.triggerSchedule();

    return replay;
  }

  async serviceStarts(): Promise<void> {
    await call(this.floor, { method: "POST", url: "/assembly-lines/service/start", payload: { repo: "o/r", startItems: TARGET } });
  }

  async route(): Promise<void> {
    const run = await this.held.release();

    if (run && !this.named.has(run.id)) this.named.set(run.id, this.idle.shift()!);
  }

  async cancel(): Promise<void> {
    const listed = await this.floor.runs.list({ open: true }, { limit: 1 });

    for (const { id } of listed.items) await call(this.floor, { method: "POST", url: `/assembly-runs/${id}/cancel`, payload: { reason: "a person gave it up" } });
  }

  async facts() {
    const runs = (await this.floor.runs.list({}, { limit: 10 })).items;
    const startedBy = await Promise.all(runs.map(async (run) => ({ run, begun: await this.floor.runs.startOf(run.id) })));

    return {
      run: runs.map((run) => [this.named.get(run.id), "sample", run.outcome === null ? "open" : { settled: run.outcome }]),
      runAbout: runs.map((run) => [this.named.get(run.id), "one"]),
      idleRun: this.idle,
      runStartedBy: startedBy.flatMap(({ run, begun }) => (begun?.kind === "schedule" ? [[this.named.get(run.id), begun.name]] : [])),
      ...(await this.settledFacts()),
      ...(await this.scheduleFacts()),
      ...(await this.carriedFacts()),
    };
  }

  private async settledFacts() {
    const waiting = (await this.ticks.settled()).filter(isUnsettled);
    const names = waiting.map((event) => this.named.get(event.runId!)!);

    return { settledStartLeft: names.filter((name) => this.mayStart.includes(name)) };
  }

  private async scheduleFacts() {
    const [kept, queued] = await Promise.all([this.floor.definitions.latest<{ payload: { body: string } }>("schedule", NIGHTLY), this.ticks.queued()]);

    return {
      schedule: kept ? [[NIGHTLY, bodyOf(kept.body)]] : [],
      scheduleTick: queued.filter(isCadence).map((event) => [NIGHTLY, momentOf(event), bodyOf(event), standingOf(event)]),
      scheduleExtraTick: queued.filter((event) => !isCadence(event) && isUnsettled(event)).map(() => NIGHTLY),
    };
  }

  /** What the held start carries: the schedule its run would remember, and the runs already about its subject. */
  private async carriedFacts() {
    const carried = await this.held.carried();

    if (!carried) return { startArrived: [], startCarries: [] };
    const { subjectKey, schedule } = carried;
    const about = (await this.floor.runs.list({ subjectKey }, { limit: 10 })).items;
    const before = asTerm(about.map((run) => this.named.get(run.id)!));

    return { startArrived: ["one"], startCarries: schedule === undefined ? [] : [["one", schedule, before]] };
  }

  private async settleScheduledRun(name: string): Promise<void> {
    const begun = await this.held.startNow({ lineId: "service", repo: "o/r", startItems: TARGET, schedule: NIGHTLY });
    const { visit } = await this.floor.runs.openVisit(begun.id, "reviewer", 1);

    await this.floor.runs.report(visit.id, { outcome: "success" });
    this.named.set(begun.id, name);
  }

  private async triggerSchedule(): Promise<void> {
    await this.floor.schedules.put(NIGHTLY, { cron: "0 0 * * *", payload: { body: "second" } });
    this.ticks.passTo(new Date(START.getTime() + HOURS_6_MS));
    await this.floor.schedules.trigger(NIGHTLY);
  }
}

/** The runs already about the subject, as the model writes them inside a fact: none, one fact, or several, which are a multiset and so are put in the order of their names. */
function asTerm(names: string[]): unknown {
  const facts = [...names].sort().map((name) => ({ runAbout: [name, "one"] }));

  if (facts.length === 0) return "none";

  return facts.length === 1 ? facts[0] : Object.fromEntries([["__", facts]]);
}
