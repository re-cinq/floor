// The lines of remembering.maude's worlds: one a tick starts, one a settling starts and one a service starts, all about the same subject.
import { TICK } from "./puts-ticks.js";
import type { LineBody, StationBody } from "../../packages/store/src/types.js";
import type { ReplayedFloor } from "../floor.js";

export const SETTLED = "internal.run.settled";

const STATION: StationBody = { kind: "human", outcomes: ["success"], needs: [], produces: [] };

export async function defineRememberingLines({ definitions }: ReplayedFloor): Promise<void> {
  await definitions.put("station", "reviewer", STATION);
  await definitions.put("line", "nightly-line", lineOf(TICK));
  await definitions.put("line", "follower", lineOf(SETTLED));
  await definitions.put("line", "service", lineOf());
}

function lineOf(on?: string): LineBody {
  return {
    entry: "reviewer",
    exit: "done",
    args: { target: { kind: "git", subject: true } },
    nodes: [{ id: "reviewer", station: "reviewer" }, { id: "done" }],
    edges: [{ from: "reviewer", to: "done", on: "success" }],
    ...(on && { start: { on: [on], args: { target: "o/r@main" } } }),
  };
}
