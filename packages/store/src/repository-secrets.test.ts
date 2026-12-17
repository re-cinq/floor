import { expect, it } from "vitest";
import { FIXED_NOW, describeOnEachStore } from "./store-harness.fixtures.js";

const SECRET = "agent-secrets-acme-shop-c566806a55dcd4dd";
const OTHER = "agent-secrets-acme-docs-0000000000000000";
const SEALED = { keyId: "k1", ephemeralKey: "ZXBr", nonce: "bm9uY2U=", ciphertext: "Y2lwaGVy" };
const LATER = new Date("2026-01-01T00:01:00Z");
const NEXT_DAY = new Date("2026-01-02T01:00:00Z");

const set = (clusterId: string, key: string, secret = SECRET) => ({ clusterId, secret, repo: "github.com/acme/shop", key, action: "set" as const, sealed: SEALED });

describeOnEachStore(
  "RepositorySecrets",
  (harness) => {
    it("answers no state for a Secret no cluster has reported on", async () => {
      expect(await harness.repositorySecrets().states(SECRET)).toEqual([]);
    });

    it("keeps the sealing key a cluster last reported and lists it by cluster", async () => {
      const secrets = harness.repositorySecrets();

      await secrets.observe("b", { sealingKey: "key-b", secrets: [] });
      await secrets.observe("a", { sealingKey: "old", secrets: [] });
      await secrets.observe("a", { sealingKey: "key-a", secrets: [] });

      expect(await secrets.sealingKeys()).toEqual([
        { clusterId: "a", sealingKey: "key-a" },
        { clusterId: "b", sealingKey: "key-b" },
      ]);
    });

    it("answers the keys cluster a holds of the Secret, and that cluster b holds none", async () => {
      const secrets = harness.repositorySecrets();

      await secrets.observe("a", {
        sealingKey: "key-a",
        secrets: [
          { name: SECRET, keys: ["npm-token", "license-key"], managed: true },
          { name: OTHER, keys: ["x"], managed: false },
        ],
      });
      await secrets.observe("b", { sealingKey: "key-b", secrets: [] });

      expect(await secrets.states(SECRET)).toEqual([
        { clusterId: "a", observedAt: FIXED_NOW, held: { name: SECRET, keys: ["license-key", "npm-token"], managed: true }, pending: [], failed: [] },
        { clusterId: "b", observedAt: FIXED_NOW, held: null, pending: [], failed: [] },
      ]);
    });

    it("forgets a Secret the cluster's next report no longer lists", async () => {
      const secrets = harness.repositorySecrets();

      await secrets.observe("a", { sealingKey: "key-a", secrets: [{ name: SECRET, keys: ["npm-token"], managed: true }] });
      await secrets.observe("a", { sealingKey: "key-a", secrets: [] });

      const [state] = await secrets.states(SECRET);

      expect(state.held).toBeNull();
    });

    it("hands cluster a its own queued changes oldest first, sealed, and none of cluster b's", async () => {
      const secrets = harness.repositorySecrets();
      const queued = await secrets.queue([set("a", "npm-token"), set("b", "npm-token"), { ...set("a", "license-key"), action: "delete", sealed: null }]);
      const pending = await secrets.pending("a");

      expect({ queuedFor: queued.map((change) => change.clusterId), pending }).toEqual({
        queuedFor: ["a", "b", "a"],
        pending: [
          { id: queued[0].id, clusterId: "a", secret: SECRET, repo: "github.com/acme/shop", key: "npm-token", action: "set", sealed: SEALED, createdAt: FIXED_NOW },
          { id: queued[2].id, clusterId: "a", secret: SECRET, repo: "github.com/acme/shop", key: "license-key", action: "delete", sealed: null, createdAt: FIXED_NOW },
        ],
      });
    });

    it("replaces a queued change of npm-token with the later one for the same cluster and Secret", async () => {
      const secrets = harness.repositorySecrets();

      await secrets.queue([set("a", "npm-token")]);
      const [second] = await secrets.queue([{ ...set("a", "npm-token"), action: "delete", sealed: null }]);
      const pending = await secrets.pending("a");

      expect(pending.map(({ id, action }) => ({ id, action }))).toEqual([{ id: second.id, action: "delete" }]);
    });

    it("drops a change once its cluster settles it, and shows it as pending until then", async () => {
      const secrets = harness.repositorySecrets();

      await secrets.observe("a", { sealingKey: "key-a", secrets: [] });
      const [change] = await secrets.queue([set("a", "npm-token")]);
      const [before] = await secrets.states(SECRET);
      const settled = await secrets.settle("a", change.id);
      const [after] = await secrets.states(SECRET);

      expect({ before: before.pending, settled, left: await secrets.pending("a"), after: after.pending }).toEqual({ before: [{ id: change.id, key: "npm-token", action: "set", createdAt: FIXED_NOW }], settled: true, left: [], after: [] });
    });

    it("keeps a change its cluster could not apply as failed with the error and without its sealed value", async () => {
      let clock = FIXED_NOW;
      const secrets = harness.repositorySecrets(() => clock);

      await secrets.observe("a", { sealingKey: "key-a", secrets: [] });
      const [change] = await secrets.queue([set("a", "npm-token")]);

      clock = LATER;
      await secrets.settle("a", change.id, "the Secret is not managed by the floor");
      const [state] = await secrets.states(SECRET);

      expect({ pending: await secrets.pending("a"), failed: state.failed }).toEqual({ pending: [], failed: [{ id: change.id, key: "npm-token", action: "set", error: "the Secret is not managed by the floor", settledAt: LATER }] });
    });

    it("refuses to settle cluster a's change for cluster b, or one already settled", async () => {
      const secrets = harness.repositorySecrets();
      const [change] = await secrets.queue([set("a", "npm-token")]);
      const id = change.id;

      expect([await secrets.settle("b", id), await secrets.settle("a", id), await secrets.settle("a", id)]).toEqual([false, true, false]);
    });

    it("answers false to settling an id that is no id", async () => {
      expect(await harness.repositorySecrets().settle("a", "not-an-id")).toBe(false);
    });

    it("forgets a change no cluster took within a day when the next one is queued", async () => {
      let clock = FIXED_NOW;
      const secrets = harness.repositorySecrets(() => clock);

      await secrets.queue([set("a", "npm-token")]);
      clock = NEXT_DAY;
      await secrets.queue([set("a", "license-key")]);
      const pending = await secrets.pending("a");

      expect(pending.map((change) => change.key)).toEqual(["license-key"]);
    });
  },
  { needs: ["repositorySecrets"] },
);
