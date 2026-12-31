// Each rule that fires in own-events.maude is one call of the code: the event the store raised for a run is taken off the queue and handed to every line, or a run is cancelled.
import type { Payload } from "@re-cinq/floor-assembly-lines";
import { createMemoryStores, type MemoryStores } from "../../packages/store/src/memory-stores.js";
import { factsOf, pendingCostMissing, runIdOf, type Seeded } from "./own-events-facts.js";
import { beginByHand } from "./own-events-lines.js";

export function ownEventsTable() {
  let stores: MemoryStores;
  let seeded: Seeded;

  const start = async (run: [string, string][], startsOnCostMissing: string[]) => {
    const [name, lineId] = run[0]!;

    stores = createMemoryStores();
    seeded = { name, runId: await beginByHand(stores, startsOnCostMissing, lineId) };
    // The loop already holds the event: a cancel drops only what nobody holds (routing:S1).
    await stores.events().claim({ names: ["internal.cost.missing"], limit: 1, claimedBy: "the-loop" });
  };

  const hearCostMissing = async (run: string) => {
    const raised = run === seeded.name ? await pendingCostMissing(stores, seeded.runId) : undefined;

    if (!raised) return;
    await stores.outside().startLines({ id: raised.id, name: raised.name, payload: raised.payload as Payload });
    await stores.events().ack(raised.id);
  };

  const cancel = async (run: string) => {
    const runId = await runIdOf(stores, seeded, run);

    if (runId) await stores.runs().cancel(runId, "by hand");
  };

  return {
    read: () => factsOf(stores, seeded),
    table: { start, "starting-line-starts-on-cost-missing": hearCostMissing, "person-cancels-run": cancel },
  };
}
