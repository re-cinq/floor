// Lines that an event starts: one that a person works, and one that wants an argument the event lacks, which is a refusal.
import type { LineBody, StationBody } from "../../packages/store/src/types.js";
import type { ReplayedFloor } from "../floor.js";

const STATION: StationBody = { kind: "human", outcomes: ["success"], needs: [], produces: [] };

export function personLine(extra: Partial<LineBody> = {}): LineBody {
  return {
    entry: "reviewer",
    exit: "done",
    args: {},
    nodes: [{ id: "reviewer", station: "reviewer" }, { id: "done" }],
    edges: [{ from: "reviewer", to: "done", on: "success" }],
    ...extra,
  };
}

export function startedOn(event: string): Partial<LineBody> {
  return { start: { on: [event], args: {} } };
}

export function refusingOn(event: string): LineBody {
  return personLine({ ...startedOn(event), args: { topic: { kind: "value" } } });
}

export async function defineLines(floor: ReplayedFloor, lines: Record<string, LineBody>): Promise<void> {
  await floor.definitions.put("station", "reviewer", STATION);

  for (const [id, body] of Object.entries(lines)) await floor.definitions.put("line", id, body);
}
