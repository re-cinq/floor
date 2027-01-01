// A run of a person's node followed by another, and its visit said as the model says it.
import type { ReplayedFloor } from "../floor.js";
import { defineLines, personLine } from "./declared-lines.js";

export const REVIEWED = { stationRun: ["one", "reviewer", 1] };

const TWO_NODES = personLine({
  nodes: [{ id: "reviewer", station: "reviewer" }, { id: "second", station: "reviewer" }, { id: "done" }],
  edges: [
    { from: "reviewer", to: "second", on: "success" },
    { from: "second", to: "done", on: "success" },
  ],
});

export async function openReviewedRun(floor: ReplayedFloor): Promise<{ runId: string; visitId: string }> {
  await defineLines(floor, { sample: TWO_NODES });
  const { run } = await floor.runs.start({ lineId: "sample", repo: "o/r", startItems: {} });
  const { visit } = await floor.runs.openVisit(run.id, "reviewer", 1);

  return { runId: run.id, visitId: visit.id };
}
