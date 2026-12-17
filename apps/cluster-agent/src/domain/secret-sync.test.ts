import { describe, expect, it } from "vitest";
import type { HeldRepositorySecret, RepositorySecretChange, RepositorySecretReport, SealedSecretValue } from "@re-cinq/floor-contracts";
import type { KeyToSet } from "../kube/repository-secrets.js";
import { createSecretSync, runSecretSyncLoop, type SecretSyncDeps } from "./secret-sync.js";

const SECRET = "agent-secrets-acme-shop-c566806a55dcd4dd";
const REPO = "github.com/acme/shop";
const SEALED: SealedSecretValue = { keyId: "this-start", ephemeralKey: "ZXBr", nonce: "bm9uY2U=", ciphertext: "Y2lwaGVy" };
const SET: RepositorySecretChange = { id: "7", secret: SECRET, repo: REPO, key: "npm-token", action: "set", sealed: SEALED };
const DELETE: RepositorySecretChange = { id: "8", secret: SECRET, repo: REPO, key: "license-key", action: "delete", sealed: null };
const REPORT_EVERY_MS = 60_000;

interface Scene {
  changes?: RepositorySecretChange[];
  held?: HeldRepositorySecret[];
  setKey?: SecretSyncDeps["store"]["setKey"];
  open?: SecretSyncDeps["keys"]["open"];
}

function scene({ changes = [], held = [], setKey, open }: Scene = {}) {
  const seen = { clusters: [] as string[], reports: [] as RepositorySecretReport[], settled: [] as { id: string; error?: string }[], set: [] as KeyToSet[], deleted: [] as string[], opened: [] as string[] };
  let clock = 0;
  let queue = changes;
  const sync = createSecretSync({
    clusterId: "east",
    now: () => clock,
    keys: {
      sealingKey: "public-key",
      keyId: "this-start",
      open:
        open ??
        ((sealed, context) => {
          seen.opened.push(`${context.clusterId}/${context.secret}/${context.key}`);

          return `opened:${sealed.ciphertext}`;
        }),
    },
    floor: {
      report: (clusterId, report) => {
        seen.clusters.push(clusterId);
        seen.reports.push(report);

        return Promise.resolve();
      },
      changes: () => {
        const pending = queue;

        queue = [];

        return Promise.resolve(pending);
      },
      settle: (clusterId, id, error) => {
        seen.clusters.push(clusterId);
        seen.settled.push(error === undefined ? { id } : { id, error });

        return Promise.resolve();
      },
    },
    store: {
      held: () => Promise.resolve(held),
      setKey:
        setKey ??
        ((change) => {
          seen.set.push(change);

          return Promise.resolve();
        }),
      deleteKey: (secret, key) => {
        seen.deleted.push(`${secret}/${key}`);

        return Promise.resolve();
      },
    },
  });

  return { sync, seen, advance: (elapsedMs: number) => void (clock += elapsedMs) };
}

describe("the cluster agent's secret sync", () => {
  it("reports its sealing key and the Secrets it holds on the first tick, before reading any change", async () => {
    const held = [{ name: SECRET, keys: ["npm-token"], managed: true }];
    const { sync, seen } = scene({ held });

    await sync.tick();

    expect(seen.reports).toEqual([{ sealingKey: "public-key", secrets: held }]);
  });

  it("reports again only once a minute has passed while nothing changes", async () => {
    const { sync, seen, advance } = scene();

    await sync.tick();
    advance(REPORT_EVERY_MS - 1);
    await sync.tick();
    advance(1);
    await sync.tick();

    expect(seen.reports).toHaveLength(2);
  });

  it("opens a set for its own cluster, Secret and key, writes the value, settles the change and reports what it now holds", async () => {
    const { sync, seen } = scene({ changes: [SET] });

    await sync.tick();

    expect({ opened: seen.opened, set: seen.set, settled: seen.settled, reports: seen.reports.length }).toEqual({
      opened: [`east/${SECRET}/npm-token`],
      set: [{ secret: SECRET, repo: REPO, key: "npm-token", value: "opened:Y2lwaGVy" }],
      settled: [{ id: "7" }],
      reports: 2,
    });
  });

  it("removes a key for a delete and settles it", async () => {
    const { sync, seen } = scene({ changes: [DELETE] });

    await sync.tick();

    expect({ deleted: seen.deleted, settled: seen.settled }).toEqual({ deleted: [`${SECRET}/license-key`], settled: [{ id: "8" }] });
  });

  it("settles a set sealed for an earlier start's key as failed, without trying to open it, and goes on to the next change", async () => {
    const { sync, seen } = scene({ changes: [{ ...SET, sealed: { ...SEALED, keyId: "earlier-start" } }, DELETE] });

    await sync.tick();

    expect({ opened: seen.opened, set: seen.set, settled: seen.settled }).toEqual({ opened: [], set: [], settled: [{ id: "7", error: "sealed for a key this agent no longer holds, since it restarted: set the secret again" }, { id: "8" }] });
  });

  it("settles a set as failed with the cluster's own words when the Secret cannot be written", async () => {
    const { sync, seen } = scene({ changes: [SET], setKey: () => Promise.reject(new Error(`the Secret ${SECRET} was made outside the floor: change it where it was made`)) });

    await sync.tick();

    expect(seen.settled).toEqual([{ id: "7", error: `the Secret ${SECRET} was made outside the floor: change it where it was made` }]);
  });

  it("settles a set that will not open as failed and never says why in the value's words", async () => {
    const { sync, seen } = scene({
      changes: [SET],
      open: () => {
        throw new Error("Unsupported state or unable to authenticate data");
      },
    });

    await sync.tick();

    expect(seen.settled).toEqual([{ id: "7", error: "the sealed value could not be opened: set the secret again" }]);
  });

  it("settles a set that carries no sealed value as failed", async () => {
    const { sync, seen } = scene({ changes: [{ ...SET, sealed: null }] });

    await sync.tick();

    expect(seen.settled).toEqual([{ id: "7", error: "a set carries no sealed value" }]);
  });
});

describe("the secret sync loop", () => {
  it("goes on to the next round after one that failed, rests between rounds and stops when told", async () => {
    const seen = { rounds: 0, errors: [] as string[], rests: [] as number[] };

    await runSecretSyncLoop({
      sync: {
        tick: () => {
          seen.rounds += 1;

          return seen.rounds === 1 ? Promise.reject(new Error("the floor could not be reached")) : Promise.resolve();
        },
      },
      running: () => seen.rounds < 3,
      sleep: (delayMs) => {
        seen.rests.push(delayMs);

        return Promise.resolve();
      },
      onError: (error) => seen.errors.push((error as Error).message),
    });

    expect(seen).toEqual({ rounds: 3, errors: ["the floor could not be reached"], rests: [5000, 5000, 5000] });
  });

  it("cuts a reason to 300 characters", async () => {
    const { sync, seen } = scene({ changes: [SET], setKey: () => Promise.reject(new Error("x".repeat(500))) });

    await sync.tick();

    expect(seen.settled.map((settled) => settled.error?.length)).toEqual([300]);
  });
});
