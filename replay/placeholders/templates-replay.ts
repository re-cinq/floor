// A line that an event starts through one template, on a floor of its own for each kind of payload.
import type { LineBody } from "@floor/store";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";

const ASKED = "replay.asked";
const BOUND_BYTES = 4096;
const OVER_BOUND = "a".repeat(BOUND_BYTES + 1);
const CREATED = 201;
const EVERY_EVENT = 10;

const NAMED = "{field}";

const PAYLOADS: Record<string, { template: string; payload: object }> = {
  flat: { template: NAMED, payload: { field: "text" } },
  lacking: { template: NAMED, payload: {} },
  nested: { template: NAMED, payload: { inner: { field: "text" } } },
  objectField: { template: NAMED, payload: { field: { inner: 1 } } },
  oversized: { template: NAMED, payload: { field: OVER_BOUND } },
  longTemplate: { template: OVER_BOUND, payload: {} },
};

const VERDICTS: [reason: string, verdict: string][] = [
  ["a template names {field}, which is not there to fill it", "notThere"],
  ["{field} is not text, a number or a boolean", "notScalar"],
  ["a rendered value is over 4096 bytes", "tooLong"],
];

const lineOf = (template: string): LineBody => ({
  entry: "first",
  exit: "done",
  args: { ticket: { kind: "value" } },
  start: { on: [ASKED], args: { ticket: template } },
  nodes: [{ id: "first", station: "first" }, { id: "done" }],
  edges: [{ from: "first", to: "done", on: "success" }],
});

/** The event keeps the reason after the name of the line. A reason the model does not know is read as it stands, so that it is seen. */
const verdictOf = (kept: string) => VERDICTS.find(([known]) => kept === `line "templated": ${known}`)?.[1] ?? kept;

export class TemplatesReplay {
  private constructor(
    private readonly floor: ReplayedFloor,
    private waiting: string[],
    private readonly asked: string,
  ) {}

  static async open(backend: FloorBackend, templateEvent: string[]): Promise<TemplatesReplay> {
    const floor = await backend.empty(() => new Date("2026-01-01T00:00:00Z"));
    const [asked] = templateEvent;

    await floor.definitions.put("station", "first", { kind: "service", outcomes: ["success", "failed"], needs: [], produces: [] });
    await floor.definitions.put("line", "templated", lineOf(PAYLOADS[asked!]!.template));

    return new TemplatesReplay(floor, templateEvent, asked!);
  }

  async route(payload: string): Promise<void> {
    if (!this.waiting.includes(payload)) return;
    const { statusCode } = await call(this.floor, { method: "POST", url: "/events", payload: { name: ASKED, payload: PAYLOADS[payload]!.payload } });

    if (statusCode !== CREATED) throw new Error(`the event was answered ${statusCode}`);
    await this.floor.loop.pass();
    this.waiting = this.waiting.filter((left) => left !== payload);
  }

  async read() {
    const [runs, events] = await Promise.all([this.floor.runs.list({}, { limit: EVERY_EVENT }), this.floor.events.feed({ name: ASKED, limit: EVERY_EVENT })]);
    const reasons = events.items.flatMap(({ lastError }) => (lastError ? [verdictOf(lastError)] : []));
    const started = runs.items.map(() => this.asked);

    return {
      templateEvent: this.waiting,
      templateStarted: started,
      templateRefused: reasons.map((verdict) => [this.asked, verdict]),
      startArrived: runs.items.map(() => "one"),
    };
  }
}
