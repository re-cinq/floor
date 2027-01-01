// The planning line of the human-steps models as the catalog holds it.
import type { LineBody, StationBody } from "../../packages/store/src/types.js";
import { call, type ReplayedFloor } from "../floor.js";

export const PERSON = "ana";

export const EVENTS: Record<string, string> = { productDecided: "product.decided", commsDecided: "comms.decided" };

export const HUMAN_STATIONS = new Set(["reviewer", "signoff"]);

const OUTCOMES = ["success", "failed"];

const answeredBy = (event: string) => [
  { on: event, when: { decision: "approved" }, outcome: "success" },
  { on: event, when: { decision: "rejected" }, outcome: "failed" },
];

const STATIONS: Record<string, StationBody> = {
  first: { kind: "agent", agentDefinition: "drafter", outcomes: OUTCOMES, needs: [], produces: [{ name: "draft", kind: "value" }] },
  reviewer: { kind: "human", outcomes: OUTCOMES, needs: [], produces: [] },
  signoff: { kind: "human", outcomes: OUTCOMES, needs: [], produces: [] },
  second: { kind: "service", outcomes: OUTCOMES, needs: [{ name: "draft", kind: "value" }], produces: [] },
};

const PLANNING: LineBody = {
  entry: "first",
  exit: "done",
  fail: "abandoned",
  args: {},
  nodes: [
    { id: "first", station: "first" },
    { id: "reviewer", station: "reviewer", reports: answeredBy(EVENTS.productDecided!) },
    { id: "signoff", station: "signoff", reports: answeredBy(EVENTS.commsDecided!) },
    { id: "second", station: "second" },
    { id: "done" },
    { id: "abandoned" },
  ],
  edges: [
    { from: "first", to: "reviewer", on: "success" },
    { from: "reviewer", to: "signoff", on: "success" },
    { from: "reviewer", to: "first", on: "failed", iterationMax: 1 },
    { from: "signoff", to: "done", on: "success" },
    { from: "signoff", to: "abandoned", on: "failed" },
    { from: "second", to: "reviewer", on: "always" },
  ],
};

const AGENT = { settings: { model: "claude-sonnet-5-6", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };

export async function putPlanning(floor: ReplayedFloor): Promise<void> {
  const { definitions } = floor;

  await definitions.put("agent_definition", "drafter", AGENT);
  await Promise.all(Object.entries(STATIONS).map(([name, body]) => definitions.put("station", name, body)));
  await definitions.put("line", "planning", PLANNING);
}

/** Posts an event at the floor and lets its loop handle what is queued. */
export async function postEvent(floor: ReplayedFloor, name: string, payload: object): Promise<string> {
  const { result } = await call(floor, { method: "POST", url: "/events", payload: { name, payload } });

  await floor.loop.pass();

  return (result as { id: string }).id;
}
