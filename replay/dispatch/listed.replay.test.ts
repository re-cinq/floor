import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { listedTable } from "./listed-table.js";

const ENDINGS = ["marks-changes-requested", "requests-changes", "approves-last", "ends-with-node-result", "ends-with-review-result", "ends-with-no-marker", "ends-with-unreadable-marker"];

const takesLate = "the sink takes the result of an open visit also after a cancel, where the model lets no agent end and its late reports are those of the markers that name success and failed";

const leftOut = {
  facts: {
    startArrived: "it only keeps a second run from being started, and no step of this replay starts one",
    agentResource: "the Agent lives in a cluster, and this replay claims and acks the dispatch without making one; replay/given-up compares it",
  },
  forbiddenCalls: Object.fromEntries(ENDINGS.map((ending) => [`dispatch-agent-${ending}`, takesLate])),
};

describe.each(floorBackends)("the outcome read from an agent's result on $name", (backend) => {
  const { table, read, close } = listedTable(backend);

  afterAll(close);
  testModel({ checkFile: new URL("listed.maude", import.meta.url), module: "DISPATCH-LISTED-REPLAY", leftOut }, table, read);
});
