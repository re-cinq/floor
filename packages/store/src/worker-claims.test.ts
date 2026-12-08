import { expect, it } from "vitest";
import { FIXED_NOW, describeOnEachStore } from "./store-harness.fixtures.js";

const LATER = new Date(FIXED_NOW.getTime() + 5_000);

describeOnEachStore(
  "WorkerClaims",
  (harness) => {
    it("lists nothing when no worker has claimed", async () => {
      expect(await harness.workerClaims().list()).toEqual([]);
    });

    it("writes nothing when a claim has no tags", async () => {
      const claims = harness.workerClaims();

      await claims.record({ tags: [], claimedBy: "worker-1" });

      expect(await claims.list()).toEqual([]);
    });

    it("lists each claimed tag sorted by tag with the claimer and the store clock", async () => {
      const claims = harness.workerClaims();

      await claims.record({ tags: ["station:b", "station:a"], claimedBy: "worker-1" });

      expect(await claims.list()).toEqual([
        { tag: "station:a", claimedBy: "worker-1", lastClaimAt: FIXED_NOW },
        { tag: "station:b", claimedBy: "worker-1", lastClaimAt: FIXED_NOW },
      ]);
    });

    it("lists one row for station:a when one claim names it twice", async () => {
      const claims = harness.workerClaims();

      await claims.record({ tags: ["station:a", "station:a"], claimedBy: "worker-1" });

      expect(await claims.list()).toEqual([{ tag: "station:a", claimedBy: "worker-1", lastClaimAt: FIXED_NOW }]);
    });

    it("replaces only the reclaimed tag when worker-2 claims station:a later", async () => {
      let clock = FIXED_NOW;
      const claims = harness.workerClaims(() => clock);

      await claims.record({ tags: ["station:a", "station:b"], claimedBy: "worker-1" });
      clock = LATER;
      await claims.record({ tags: ["station:a"], claimedBy: "worker-2" });

      expect(await claims.list()).toEqual([
        { tag: "station:a", claimedBy: "worker-2", lastClaimAt: LATER },
        { tag: "station:b", claimedBy: "worker-1", lastClaimAt: FIXED_NOW },
      ]);
    });

    it("hands out copies so mutating a listed row leaves the next list unchanged", async () => {
      const claims = harness.workerClaims();

      await claims.record({ tags: ["station:a"], claimedBy: "worker-1" });
      const [row] = await claims.list();
      row.claimedBy = "intruder";
      row.lastClaimAt.setTime(0);

      expect(await claims.list()).toEqual([{ tag: "station:a", claimedBy: "worker-1", lastClaimAt: FIXED_NOW }]);
    });
  },
  { needs: ["workerClaims" as const] },
);
