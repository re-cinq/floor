import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { changesTable, without } from "./changes-table.js";

const NO_ASKED_NOTE = "the floor keeps no note that a delete was asked, only the queued removal, which secretQueue compares";
const BY_CHANGES = "what a Secret made by someone else changes is a write into it; replay/secrets/changes replays this step";

const leftOut = {
  facts: { deleteAsked: NO_ASKED_NOTE },
  rules: { "secrets-agent-restarts": BY_CHANGES, "secrets-cluster-is-removed": BY_CHANGES, "secrets-cluster-token-is-revoked": BY_CHANGES, "secrets-stale-set-settles-as-failed": BY_CHANGES },
};

describe.each(floorBackends)("a repository Secret that someone else made, on $name", (backend) => {
  const { open, steps, read } = changesTable(backend);
  const written = without(steps, ["time-passes", "cluster-agent-registers", "secrets-agent-restarts", "secrets-stale-set-settles-as-failed", "secrets-cluster-is-removed", "secrets-cluster-token-is-revoked"]);
  const table = { start: (now: number[], cluster: [string, { seenAt: number }][], secretOfOthers: string[], admissionPolicy?: string[]) => open(now, cluster, secretOfOthers, admissionPolicy), ...written };

  afterAll(backend.close);
  testModel({ checkFile: new URL("foreign.maude", import.meta.url), module: "SECRETS-FOREIGN-REPLAY", leftOut }, table, read);
});
