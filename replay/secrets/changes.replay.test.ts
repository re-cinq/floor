import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { changesTable, without } from "./changes-table.js";

const NO_ASKED_NOTE = "the floor keeps no note that a delete was asked, only the queued removal, which secretQueue compares";
const RESTART_REPORTS = "a restarted agent reports its new key at once, so where the floor holds no key of the cluster the same call is secrets-agent-reports-sealing-key";

const leftOut = {
  facts: { deleteAsked: NO_ASKED_NOTE },
  forbiddenCalls: { "secrets-agent-restarts": RESTART_REPORTS },
};

describe.each(floorBackends)("the keys of a repository Secret on one cluster, on $name", (backend) => {
  const { open, steps, read } = changesTable(backend);
  const sameMinute = without(steps, ["time-passes", "cluster-agent-registers"]);
  const table = { start: (now: number[], cluster: [string, { seenAt: number }][]) => open(now, cluster), ...sameMinute };

  afterAll(backend.close);
  testModel({ checkFile: new URL("changes.maude", import.meta.url), module: "SECRETS-CHANGES-REPLAY", leftOut }, table, read);
});
