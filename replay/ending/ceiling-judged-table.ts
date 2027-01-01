// From each rule that fires in ceiling-judged.maude to the step of the replay that does it; where the 200th visit led is read off the line the run executes.
import type { LineBody } from "../../packages/store/src/types.js";
import { CeilingReplay, type Given } from "./ceiling-replay.js";
import { RUN, type Harness } from "./world.js";

const ENDS: Record<string, string> = { done: "exit", abandoned: "failNode" };

export function ceilingJudgedTable(harness: Harness) {
  let replay: CeilingReplay;

  const start = async (visit: Given["visit"]) => {
    replay = await CeilingReplay.open(harness, { visit });
  };

  const succeeds = () => replay.reportSecond("success");
  const cancel = () => replay.cancel();

  const ledTo = async () => {
    const second = (await replay.reportedSecond()).at(0);
    const line = await harness.definitions().latest<LineBody>("line", "sample");
    const { edges } = line!.body;
    const edge = edges.find(({ from, on }) => from === "second" && on === second?.report?.outcome);

    return edge ? [[RUN, ENDS[edge.to] ?? edge.to]] : [];
  };

  const read = async () => {
    const [facts, judged] = await Promise.all([replay.read(), ledTo()]);

    return { ...facts, ceilingLeft: judged.length === 0 ? [RUN] : [], ceilingJudgedAt: judged };
  };

  return { read, table: { start, "two-hundredth-visit-reports": succeeds, "person-cancels-run": cancel } };
}
