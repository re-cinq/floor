// A line of two nodes, the second starting by hand with the item the first produced.
import { startEventName } from "@re-cinq/floor-assembly-lines";
import type { LineBody, StationBody } from "../../packages/store/src/types.js";
import type { ReplayedFloor } from "../floor.js";

const FIRST: StationBody = { kind: "service", outcomes: ["success"], needs: [], produces: [{ name: "draft", kind: "value" }] };
const SECOND: StationBody = { kind: "service", outcomes: ["success"], needs: [{ name: "draft", kind: "value" }], produces: [] };
const LINE: LineBody = {
  entry: "first",
  exit: "done",
  fail: "broken",
  args: { target: { kind: "git", subject: true } },
  nodes: [{ id: "first", station: "first" }, { id: "second", station: "second" }, { id: "done" }, { id: "broken" }],
  edges: [
    { from: "first", to: "second", on: "success" },
    { from: "second", to: "done", on: "success" },
    { from: "second", to: "broken", on: "always" },
  ],
};

export const HAND_START = startEventName({ id: "second", station: "second" });
export const FIRST_START = startEventName({ id: "first", station: "first" });

export async function startTwoNodeRun({ definitions, runs }: ReplayedFloor): Promise<string> {
  await definitions.put("station", "first", FIRST);
  await definitions.put("station", "second", SECOND);
  await definitions.put("line", "sample", LINE);

  return (await runs.start({ lineId: "sample", repo: "o/r", startItems: { target: { kind: "git", ref: "o/r@main", by: "start" } } })).run.id;
}
