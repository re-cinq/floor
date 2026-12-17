import { expect, it } from "vitest";
import type { RepositorySecrets } from "./repository-secrets.js";
import { FIXED_NOW, describeOnEachStore } from "./store-harness.fixtures.js";

const SECRET = "agent-secrets-acme-shop-c566806a55dcd4dd";
const OTHER = "agent-secrets-acme-docs-0000000000000000";
const SEALED = { keyId: "k1", ephemeralKey: "ZXBr", nonce: "bm9uY2U=", ciphertext: "Y2lwaGVy" };
const LATER = new Date("2026-01-01T00:01:00Z");
const NEXT_DAY = new Date("2026-01-02T01:00:00Z");

const set = (clusterId: string, key: string, secret = SECRET) => ({ clusterId, secret, repo: "github.com/acme/shop", key, action: "set" as const, sealed: SEALED });

async function holdingNpmToken(secrets: RepositorySecrets): Promise<RepositorySecrets> {
  await secrets.observe("a", "key-a");
  const [done] = await secrets.queue([set("a", "npm-token")]);

  await secrets.settle("a", done.id);

  return secrets;
}

describeOnEachStore(
  "RepositorySecrets",
  (harness) => {
    it("answers no state for a Secret no cluster has reported on", async () => {
      expect(await harness.repositorySecrets().states(SECRET)).toEqual([]);
    });

    it("keeps the sealing key a cluster last reported and lists it by cluster", async () => {
      const secrets = harness.repositorySecrets();

      await secrets.observe("b", "key-b");
      await secrets.observe("a", "old");
      await secrets.observe("a", "key-a");

      expect(await secrets.sealingKeys()).toEqual([
        { clusterId: "a", sealingKey: "key-a" },
        { clusterId: "b", sealingKey: "key-b" },
      ]);
    });

    it("records the keys cluster a settled as set, sorted, without the one it settled as deleted, and none for cluster b or another Secret", async () => {
      const secrets = harness.repositorySecrets();

      await secrets.observe("a", "key-a");
      await secrets.observe("b", "key-b");
      for (const change of await secrets.queue([set("a", "npm-token"), set("a", "license-key"), set("a", "old-key"), set("a", "elsewhere", OTHER)])) await secrets.settle("a", change.id);
      for (const change of await secrets.queue([{ ...set("a", "old-key"), action: "delete", sealed: null }])) await secrets.settle("a", change.id);

      expect(await secrets.states(SECRET)).toEqual([
        { clusterId: "a", observedAt: FIXED_NOW, keys: ["license-key", "npm-token"], pending: [], failed: [] },
        { clusterId: "b", observedAt: FIXED_NOW, keys: [], pending: [], failed: [] },
      ]);
    });

    it("lists a cluster that has only a change of the Secret on record, with no sealing key and no key", async () => {
      const secrets = harness.repositorySecrets();
      const [change] = await secrets.queue([set("a", "npm-token")]);

      expect(await secrets.states(SECRET)).toEqual([{ clusterId: "a", observedAt: null, keys: [], pending: [{ id: change.id, key: "npm-token", action: "set", createdAt: FIXED_NOW }], failed: [] }]);
    });

    it("records no key for a set its cluster could not make", async () => {
      const secrets = harness.repositorySecrets();

      await secrets.observe("a", "key-a");
      const [change] = await secrets.queue([set("a", "npm-token")]);

      await secrets.settle("a", change.id, "refused");
      const [state] = await secrets.states(SECRET);

      expect(state.keys).toEqual([]);
    });

    it("forgets everything of a removed cluster: its sealing key, its keys and its changes", async () => {
      const secrets = await holdingNpmToken(harness.repositorySecrets());

      await secrets.queue([set("a", "license-key")]);
      await secrets.forget("a");

      expect({ keys: await secrets.sealingKeys(), states: await secrets.states(SECRET), pending: await secrets.pending("a") }).toEqual({ keys: [], states: [], pending: [] });
    });

    it("drops a cluster's sealing key when its token is revoked, shows the sets sealed for it as failed without their values, and keeps its keys and its queued deletes", async () => {
      const secrets = await holdingNpmToken(harness.repositorySecrets());

      const [sealed, removal] = await secrets.queue([set("a", "license-key"), { ...set("a", "old-key"), action: "delete", sealed: null }]);

      await secrets.unseal("a");
      const pending = await secrets.pending("a");

      expect({ keys: await secrets.sealingKeys(), states: await secrets.states(SECRET), pending: pending.map((change) => change.id) }).toEqual({
        keys: [],
        states: [
          {
            clusterId: "a",
            observedAt: null,
            keys: ["npm-token"],
            pending: [{ id: removal.id, key: "old-key", action: "delete", createdAt: FIXED_NOW }],
            failed: [{ id: sealed.id, key: "license-key", action: "set", error: "the cluster's token was revoked before its agent took this change: set the secret again", settledAt: FIXED_NOW }],
          },
        ],
        pending: [removal.id],
      });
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

    it("drops cluster b's queued set of npm-token when a later set of it is queued for cluster a alone, so b never applies the older value", async () => {
      const secrets = harness.repositorySecrets();

      await secrets.queue([set("a", "npm-token"), set("b", "npm-token"), set("b", "license-key")]);
      await secrets.queue([set("a", "npm-token")]);
      const pending = await secrets.pending("b");

      expect(pending.map((change) => change.key)).toEqual(["license-key"]);
    });

    it("keeps cluster b's queued delete of npm-token when a later set of it is queued for cluster a alone", async () => {
      const secrets = harness.repositorySecrets();

      await secrets.queue([set("a", "npm-token"), { ...set("b", "npm-token"), action: "delete", sealed: null }]);
      await secrets.queue([set("a", "npm-token")]);
      const pending = await secrets.pending("b");

      expect(pending.map(({ key, action }) => ({ key, action }))).toEqual([{ key: "npm-token", action: "delete" }]);
    });

    it("still hands a cluster a delete that has waited more than a day, and shows a set that waited as long as failed instead of dropping it", async () => {
      let clock = FIXED_NOW;
      const secrets = harness.repositorySecrets(() => clock);
      const [removal, stale] = await secrets.queue([{ ...set("a", "old-key"), action: "delete", sealed: null }, set("a", "npm-token")]);

      await secrets.observe("a", "key-a");
      clock = NEXT_DAY;
      const pending = await secrets.pending("a");
      const [state] = await secrets.states(SECRET);

      expect({ pending: pending.map((change) => change.id), failed: state.failed }).toEqual({
        pending: [removal.id],
        failed: [{ id: stale.id, key: "npm-token", action: "set", error: "no cluster agent took this change within a day: set the secret again", settledAt: NEXT_DAY }],
      });
    });

    it("keeps a queued delete of npm-token when a set of it is queued for the same cluster, and hands out the delete first", async () => {
      const secrets = harness.repositorySecrets();

      await secrets.queue([{ ...set("a", "npm-token"), action: "delete", sealed: null }]);
      await secrets.queue([set("a", "npm-token")]);
      const pending = await secrets.pending("a");

      expect(pending.map((change) => change.action)).toEqual(["delete", "set"]);
    });

    it("hands a cluster no set that has waited more than a day", async () => {
      let clock = FIXED_NOW;
      const secrets = harness.repositorySecrets(() => clock);

      await secrets.queue([set("a", "npm-token")]);
      clock = NEXT_DAY;

      expect(await secrets.pending("a")).toEqual([]);
    });

    it("drops a change once its cluster settles it, and shows it as pending until then", async () => {
      const secrets = harness.repositorySecrets();

      await secrets.observe("a", "key-a");
      const [change] = await secrets.queue([set("a", "npm-token")]);
      const [before] = await secrets.states(SECRET);
      const settled = await secrets.settle("a", change.id);
      const [after] = await secrets.states(SECRET);

      expect({ before: before.pending, settled, left: await secrets.pending("a"), after: after.pending }).toEqual({ before: [{ id: change.id, key: "npm-token", action: "set", createdAt: FIXED_NOW }], settled: true, left: [], after: [] });
    });

    it("keeps a change its cluster could not apply as failed with the error and without its sealed value", async () => {
      let clock = FIXED_NOW;
      const secrets = harness.repositorySecrets(() => clock);

      await secrets.observe("a", "key-a");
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
  },
  { needs: ["repositorySecrets"] },
);
