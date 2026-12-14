import { expect, it } from "vitest";
import { CLAIM_WINDOW_MS } from "./metrics-sql.js";
import { describeOnEachStore, type StoreHarnessWith } from "./store-harness.fixtures.js";

type ClaimWindowStores = StoreHarnessWith<"runs">;

const NOW = new Date("2026-11-13T15:30:00Z");
const ONE_SECOND_MS = 1000;
const ONE_MS = 1;
const SHORT_WAIT_MS = 100;
const HALF_SECOND_MS = 500;

describeOnEachStore("RunStore.metrics claim window", (harness) => {
  it("counts an acked dispatch claimed past the window cutoff and leaves out ones claimed at or before it", async () => {
    const atCutoff = new Date(NOW.getTime() - CLAIM_WINDOW_MS);
    await ackDispatchClaimedAt(harness, new Date(atCutoff.getTime() - ONE_SECOND_MS), SHORT_WAIT_MS);
    await ackDispatchClaimedAt(harness, atCutoff, SHORT_WAIT_MS);
    await ackDispatchClaimedAt(harness, new Date(atCutoff.getTime() + ONE_MS), HALF_SECOND_MS);

    expect((await harness.runs().metrics(NOW)).claimLatencies).toEqual([
      {
        labels: {},
        buckets: [
          { upTo: 0.1, count: 0 },
          { upTo: 0.2, count: 0 },
          { upTo: 0.4, count: 0 },
          { upTo: 0.8, count: 1 },
          { upTo: 1.6, count: 1 },
          { upTo: 3.2, count: 1 },
          { upTo: 6.4, count: 1 },
          { upTo: 12.8, count: 1 },
          { upTo: 25.6, count: 1 },
          { upTo: 51.2, count: 1 },
        ],
        sum: 0.5,
        count: 1,
      },
    ]);
  });

  it("has no claim latency when every acked dispatch was claimed at or before the window cutoff", async () => {
    const atCutoff = new Date(NOW.getTime() - CLAIM_WINDOW_MS);
    await ackDispatchClaimedAt(harness, new Date(atCutoff.getTime() - ONE_SECOND_MS), SHORT_WAIT_MS);
    await ackDispatchClaimedAt(harness, atCutoff, SHORT_WAIT_MS);

    expect((await harness.runs().metrics(NOW)).claimLatencies).toEqual([]);
  });
}, { needs: ["runs"] });

async function ackDispatchClaimedAt(harness: ClaimWindowStores, claimedAt: Date, waitMs: number): Promise<void> {
  const availableAt = new Date(claimedAt.getTime() - waitMs);
  const { id } = await harness.events(() => availableAt).enqueue({ name: "work.ready", payload: {}, availableAt });

  await harness.events(() => claimedAt).claim({ names: ["work.ready"], limit: 1, claimedBy: "worker" });
  await harness.events(() => claimedAt).ack(id);
}
