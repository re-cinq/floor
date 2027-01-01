import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../blobs/floor.js";
import { reportsTable } from "./reports-table.js";

const oneHappening = "the model walks one refusal or repeat in a world, to stay small";

const leftOut = {
  facts: { startArrived: "the check file puts it there only so that no run is begun, and no store keeps a list of the starts that arrived" },
  forbiddenCalls: {
    "contract-station-reports-unlisted-outcome": `${oneHappening}, and on an open visit alone, while POST /events refuses an unlisted outcome however often and on a reported visit too`,
    "contract-handler-throws-and-reports-failed": "the model has the handler throw at the inspector in an open run alone, while the floor takes failed from any station and writes it on a settled run too, as runs:E10 says",
    "contract-station-reports-cancelled": `${oneHappening}, and on an open visit alone, while POST /events refuses an unlisted cancelled however often and on a reported visit too`,
    "contract-listed-cancelled-is-taken": "the model takes a listed cancelled in an open run alone, while the floor writes it on the open visit of a settled run too, as runs:E10 says",
    "contract-report-is-sent-again": `${oneHappening}, while the floor takes an equal report again after any of them`,
    "contract-different-report-arrives": `${oneHappening}, while the floor refuses a different report after any of them`,
  },
};

describe.each(floorBackends)("the outcomes a posted report may carry, on $name", (backend) => {
  const { table, read, close } = reportsTable(backend);

  afterAll(close);
  testModel({ checkFile: new URL("reports.maude", import.meta.url), module: "STATION-CONTRACT-REPLAY", leftOut }, table, read);
});
