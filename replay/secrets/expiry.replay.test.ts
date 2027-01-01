import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { changesTable, expirySteps, without } from "./changes-table.js";

const NO_ASKED_NOTE = "the floor keeps no note that a delete was asked, only the queued removal, which secretQueue compares";
const BY_CHANGES = "this step does not depend on a day passing; replay/secrets/changes replays it";
const DELETE_WAITS = "a removal never expires, and with one ahead of an old set the agent asks and settles in one round; replay/secrets/changes replays the delete";
const ASKS_FIRST = "an agent that takes a change asks for its changes first, which expires the old sets, and that is secrets-agent-asks-for-changes";

const leftOut = {
  facts: { deleteAsked: NO_ASKED_NOTE },
  rules: {
    "secrets-service-deletes-key": DELETE_WAITS,
    "secrets-agent-restarts": BY_CHANGES,
    "secrets-stale-set-settles-as-failed": BY_CHANGES,
    "secrets-cluster-is-removed": BY_CHANGES,
    "secrets-cluster-token-is-revoked": BY_CHANGES,
  },
  forbiddenCalls: { "secrets-change-settles-as-made": ASKS_FIRST, "secrets-change-settles-as-failed": ASKS_FIRST },
};

describe.each(floorBackends)("a set that waits a day for a cluster that went away, on $name", (backend) => {
  const { open, steps, world, read } = changesTable(backend);
  const kept = without(steps, ["secrets-service-deletes-key", "secrets-agent-restarts", "secrets-stale-set-settles-as-failed", "secrets-cluster-is-removed", "secrets-cluster-token-is-revoked"]);
  const table = { start: (now: number[], cluster: [string, { seenAt: number }][]) => open(now, cluster), ...kept, ...expirySteps(world) };

  afterAll(backend.close);
  testModel({ checkFile: new URL("expiry.maude", import.meta.url), module: "SECRETS-EXPIRY-REPLAY", leftOut }, table, read);
});
