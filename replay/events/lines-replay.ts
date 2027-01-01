// An event two lines declare is claimed and handled by the loop's dispatcher, then called on late as a worker would.
import { Dispatcher } from "../../apps/api/src/engine/dispatcher.js";
import type { FloorBackend, ReplayedFloor } from "../floor.js";
import { defineLines, personLine, refusingOn, startedOn } from "./declared-lines.js";
import { standingOf } from "./queue-model.js";

const NAME = "replay.declared";
const LOOP = "the-loop";
const STARTS = "starts";

export class LinesReplay {
  private id = "";
  private lastSaid: string | null = null;

  private constructor(
    private readonly floor: ReplayedFloor,
    private lateCallLeft: boolean[],
  ) {}

  static async open(backend: FloorBackend, lateCallLeft: boolean[]): Promise<LinesReplay> {
    const replay = new LinesReplay(await backend.empty(() => new Date("2026-01-01T00:00:00Z")), lateCallLeft);

    await replay.queueDeclared();

    return replay;
  }

  async handle(): Promise<void> {
    const claimed = await this.event();

    if (standingOf(claimed) === "dead") return;
    const { runs, events, outside, schedules, clusters } = this.floor;

    await new Dispatcher({ runs, events, outside, schedules, clusters, claimedBy: LOOP })["handle"](claimed);
    this.lastSaid = (await this.event()).lastError;
  }

  async callLate(): Promise<void> {
    const settled = await this.event();

    if (settled.deadAt === null) return;
    await this.floor.events.ack(this.id);
    await this.floor.events.fail(this.id, "said too late");
    await this.floor.events.deadLetter(this.id, "said too late");
    this.lateCallLeft = [];
  }

  async facts() {
    const current = await this.event();
    const runsStarted = await this.floor.runs.list({ lineId: STARTS }, { limit: 10 });
    const isDead = current.deadAt !== null;

    return {
      queuedEvent: [["outside", standingOf(current)]],
      storeRefused: ["outside"].filter(() => isDead && current.attempts === 1),
      lineStartedBeside: ["outside"].filter(() => isDead && runsStarted.items.length > 0),
      deadErrorRewritten: ["outside"].filter(() => isDead && current.lastError !== this.lastSaid),
      lateCallOnSettledLeft: this.lateCallLeft,
    };
  }

  private async queueDeclared(): Promise<void> {
    await defineLines(this.floor, { refuses: refusingOn(NAME), [STARTS]: personLine(startedOn(NAME)) });
    this.id = (await this.floor.events.enqueue({ name: NAME, payload: {} })).id;
    await this.floor.events.claim({ names: [NAME], limit: 1, claimedBy: LOOP });
  }

  private async event() {
    return (await this.floor.events.get(this.id))!;
  }
}
