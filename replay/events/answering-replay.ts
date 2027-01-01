// A run waits on a person's node that an event answers; the same event is declared by a line it cannot start, and the loop's dispatcher handles it.
import { Dispatcher } from "../../apps/api/src/engine/dispatcher.js";
import type { FloorBackend, ReplayedFloor } from "../floor.js";
import { defineLines, personLine, refusingOn } from "./declared-lines.js";
import { standingOf } from "./queue-model.js";

const NAME = "replay.answer";
const LOOP = "the-loop";
const ANSWERED = personLine({ nodes: [{ id: "reviewer", station: "reviewer", reports: [{ on: NAME, outcome: "success" }] }, { id: "done" }] });

export class AnsweringReplay {
  private id = "";
  private runId = "";

  private constructor(private readonly floor: ReplayedFloor) {}

  static async open(backend: FloorBackend): Promise<AnsweringReplay> {
    const replay = new AnsweringReplay(await backend.empty(() => new Date("2026-01-01T00:00:00Z")));

    await replay.queueAnswer();

    return replay;
  }

  async handle(): Promise<void> {
    const claimed = await this.event();

    if (standingOf(claimed) === "dead") return;
    const { runs, events, outside, schedules, clusters } = this.floor;

    await new Dispatcher({ runs, events, outside, schedules, clusters, claimedBy: LOOP })["handle"](claimed);
  }

  async facts() {
    const [current, visits, runs] = await Promise.all([this.event(), this.floor.runs.visits(this.runId), this.floor.runs.list({}, { limit: 10 })]);
    const isDead = current.deadAt !== null;
    const beside = runs.items.some((run) => run.id !== this.runId);
    const answered = visits.some((visit) => visit.report !== null);

    return {
      queuedEvent: [["outside", standingOf(current)]],
      storeRefused: ["outside"].filter(() => isDead && current.attempts === 1),
      lineStartedBeside: ["outside"].filter(() => isDead && beside),
      answeredAndDead: ["outside"].filter(() => isDead && answered),
    };
  }

  private async queueAnswer(): Promise<void> {
    await defineLines(this.floor, { waits: ANSWERED, refuses: refusingOn(NAME) });
    this.runId = (await this.floor.runs.start({ lineId: "waits", repo: "o/r", startItems: {} })).run.id;
    await this.floor.runs.openVisit(this.runId, "reviewer", 1);
    this.id = (await this.floor.events.enqueue({ name: NAME, payload: { runId: this.runId } })).id;
    await this.floor.events.claim({ names: [NAME], limit: 1, claimedBy: LOOP });
  }

  private async event() {
    return (await this.floor.events.get(this.id))!;
  }
}
