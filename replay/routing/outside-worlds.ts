// The runs each outside replay begins from, walked to where its model starts, and the lines they walk.
import type { LineBody } from "../../packages/store/src/types.js";
import { putLines, reportOnOpenRun, runLoop, type Harness } from "../ending/world.js";

export type World = "unheld" | "answering" | "redelivery";

export const REVIEW_DONE = "review.done";
export const FOLLOW_LINE = "follow";
export const SUBJECT_KEY = "ticket:one";
export const SHOP_REPO = "github.com/re-cinq/shop";

const REVIEW_NODE = { id: "reviewer", station: "reviewer", reports: [{ on: REVIEW_DONE, outcome: "success" }] };

const APPROVAL: LineBody = {
  entry: "first",
  exit: "done",
  args: {},
  nodes: [{ id: "first", station: "first" }, REVIEW_NODE, { id: "second", station: "second" }, { id: "done" }],
  edges: [
    { from: "first", to: "reviewer", on: "success" },
    { from: "reviewer", to: "second", on: "success" },
    { from: "second", to: "done", on: "success" },
  ],
};

const IDLE: LineBody = {
  entry: "worked",
  exit: "done",
  args: {},
  nodes: [{ id: "worked", station: "worked" }, REVIEW_NODE, { id: "done" }],
  edges: [
    { from: "worked", to: "reviewer", on: "success" },
    { from: "reviewer", to: "done", on: "success" },
  ],
};

/** A line that declares the answering event as its start event, so that an event which answers has something to start. */
const FOLLOW: LineBody = { entry: "done", exit: "done", args: {}, start: { on: [REVIEW_DONE], args: {} }, nodes: [{ id: "done" }], edges: [] };

export async function openWorld(harness: Harness, world: World): Promise<Map<string, string>> {
  await harness.reset();
  await harness.definitions().put("station", "worked", { kind: "service", outcomes: ["success"], needs: [], produces: [] });
  await putLines(harness, { [FOLLOW_LINE]: FOLLOW, approval: approvalOf(world), idle: IDLE });

  return WORLDS[world](harness);
}

const approvalOf = (world: World): LineBody => (world === "answering" ? { ...APPROVAL, entry: "reviewer", args: { ticket: { kind: "value", subject: true } } } : APPROVAL);

async function begin(harness: Harness, lineId: string, repo: string | null, startItems: Record<string, { kind: "value"; ref: string; by: string }>): Promise<string> {
  const { run } = await harness.runs().start({ lineId, repo, startItems });

  await runLoop(harness);

  return run.id;
}

const ticket = { ticket: { kind: "value" as const, ref: "one", by: "start" } };

const WORLDS: Record<World, (harness: Harness) => Promise<Map<string, string>>> = {
  unheld: async (harness) => new Map([["one", await begin(harness, "idle", null, {})]]),
  answering: async (harness) => {
    const one = await begin(harness, "approval", null, ticket);
    const two = await begin(harness, "approval", SHOP_REPO, ticket);

    return new Map([["one", one], ["two", two]]);
  },
  redelivery: async (harness) => {
    const one = await begin(harness, "approval", null, {});

    await reportOnOpenRun(harness, one, "first", "success");

    return new Map([["one", one]]);
  },
};
