import { expect, it } from "vitest";
import { FIXED_NOW, runScenarios, startReviewRunOn } from "./assembly-run-store.fixtures.js";
import { describeOnEachStore, type StoreHarnessWith } from "./store-harness.fixtures.js";
import type { Report } from "./types.js";

type Harness = StoreHarnessWith<"runs" | "definitions">;

const SIX_MINUTES_MS = 6 * 60_000;
const SUCCESS: Report = { outcome: "success" };
const OUT_OF_CREDIT: Report = { outcome: "failed", error: "Your credit balance is too low to access the Anthropic API." };

function claimDispatches(harness: Harness, now: () => Date = () => FIXED_NOW) {
  return harness.events(now).claim({ names: ["station_run.dispatch"], limit: 100, claimedBy: "cluster-agent" });
}

describeOnEachStore(
  "RunStore.report sent a second time with an equal report",
  (harness) => {
    const scenarios = runScenarios(harness);

    it("queues no station_run.abort when a worker claimed the dispatch only after the first report", async () => {
      const { runId, visitId } = await scenarios.openEntryVisit();
      await harness.runs().report(visitId, SUCCESS);
      await claimDispatches(harness);

      await harness.runs().report(visitId, SUCCESS);
      const events = await harness.events().listByRun(runId);

      expect(events.filter((event) => event.name === "station_run.abort")).toEqual([]);
    });

    it("leaves another run's agent dispatch claimable when the out of credit pause of minute 0 ended at minute 5", async () => {
      let clock = FIXED_NOW;
      const now = () => clock;
      const { visitId } = await scenarios.openEntryVisit();
      const [firstDispatch] = await claimDispatches(harness);
      await harness.events().ack(firstDispatch!.id);
      await harness.runs(now).report(visitId, OUT_OF_CREDIT);
      clock = new Date(FIXED_NOW.getTime() + SIX_MINUTES_MS);
      const otherRunId = await startReviewRunOn(() => harness.runs(now), "github.com/re-cinq/lore", "https://github.com/re-cinq/lore/pull/413");
      const { visit: otherVisit } = await harness.runs(now).openVisit(otherRunId, "review", 1);

      await harness.runs(now).report(visitId, OUT_OF_CREDIT);
      const claimed = await claimDispatches(harness, now);

      expect(claimed.map((event) => event.payload)).toEqual([{ visitId: otherVisit.id }]);
    });

    it("leaves the run's events as they were when the first success report moved it on to retrospective", async () => {
      const { runId, visitId } = await scenarios.openEntryVisit();
      await claimDispatches(harness);
      await harness.runs().report(visitId, SUCCESS);
      const before = await harness.events().listByRun(runId);

      await harness.runs().report(visitId, SUCCESS);
      const after = await harness.events().listByRun(runId);

      expect(after).toEqual(before);
    });
  },
  { needs: ["runs", "definitions"] },
);
