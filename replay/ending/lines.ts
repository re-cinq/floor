// The sample line, the line of one node and the line that waits for a person at its entry, as the models walk them.
import type { LineBody } from "../../packages/store/src/types.js";

export const SUBJECT_ARGS: LineBody["args"] = { ticket: { kind: "value", subject: true } };

const SAMPLE: LineBody = {
  entry: "first",
  exit: "done",
  fail: "abandoned",
  args: {},
  nodes: [{ id: "first", station: "first" }, { id: "second", station: "second" }, { id: "done" }, { id: "abandoned" }],
  edges: [
    { from: "first", to: "second", on: "success" },
    { from: "first", to: "first", on: "failed", iterationMax: 1 },
    { from: "second", to: "done", on: "success" },
    { from: "second", to: "abandoned", on: "always" },
  ],
};

const SINGLE: LineBody = { entry: "done", exit: "done", args: {}, nodes: [{ id: "done" }], edges: [] };

/** The model's reviewed line begins at the first station; the one world of it that is replayed stands at the reviewer, so the walk begins there. */
const REVIEWED: LineBody = {
  entry: "reviewer",
  exit: "done",
  args: {},
  nodes: [{ id: "reviewer", station: "reviewer" }, { id: "done" }],
  edges: [{ from: "reviewer", to: "done", on: "success" }],
};

export function endingLines(sampleArgs: LineBody["args"]): Record<string, LineBody> {
  return { sample: { ...SAMPLE, args: sampleArgs }, single: SINGLE, reviewed: REVIEWED };
}
