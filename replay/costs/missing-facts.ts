// What the run, record, cost and event stores hold of the one run, said as the cost facts of the model. The one priced call of a replay is said as often as the cost of the run counts its dollar, which is once.
import { callOf, type Harness } from "../ending/world.js";
import type { StoreHarnessWith } from "../../packages/store/src/store-harness.fixtures.js";
import type { Visit } from "../../packages/store/src/types.js";

export type CostHarness = Harness & StoreHarnessWith<"records" | "costs">;

const EVERY_RECORD = 10;
const EVERY_EVENT = 50;

export const modelNamed = (model: string) => `model-${model}`;

export async function costFacts(harness: CostHarness, runId: string) {
  const visits = await harness.runs().visits(runId);
  const calls = (await Promise.all(visits.map((visit) => callsOf(harness, visit)))).flat();
  const counted = (await harness.costs().ofRun(runId))?.costUsd ?? 0;
  const ended = calls.filter(({ visit }) => visit.report !== null);

  return {
    recordOf: calls.map(({ visit }) => [callOf(visit), "llmCall"]),
    costCall: calls.map(({ visit, model }) => [callOf(visit), model, "price"]),
    costPriced: ended.flatMap(({ visit, model }) => Array.from({ length: counted }, () => [callOf(visit), model, "agent"])),
    costMissing: await missingFacts(harness, visits),
  };
}

async function callsOf(harness: CostHarness, visit: Visit): Promise<{ visit: Visit; model: string }[]> {
  const { items: noted } = await harness.records().list(visit.id, "llm_call", { limit: EVERY_RECORD });

  return noted.map(({ body }) => ({ visit, model: (body as { model: string }).model.replace("model-", "") }));
}

const STANDINGS: Record<string, string> = { success: "succeeded", failed: "failed", cancelled: "cancelled" };

export async function missingFacts(harness: Harness, visits: Visit[]) {
  const page = await harness.events().feed({ name: "internal.cost.missing", limit: EVERY_EVENT });

  return page.items.map((event) => {
    const { visitId } = event.payload as { visitId: string };
    const visit = visits.find(({ id }) => id === visitId)!;

    return [callOf(visit), STANDINGS[visit.report!.outcome]];
  });
}
