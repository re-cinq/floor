import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "./floor.js";
import { reapTables } from "./reap-table.js";

const forbiddenCalls = {
  "report-fails-on-settled-run": "on a running run, or before any cancel, this call is a person's failed report, which the model of this world has no rule for: its person reports success alone",
};
const leftOut = {
  forbiddenCalls,
  facts: {
    startArrived: "the check files put it there only so that no other start is made, and no store keeps a list of the starts that arrived",
    unattendedVisits: "the floor counts unattended visits from the visits each time it walks and stores no such count",
  },
};
const reapLeftOut = {
  forbiddenCalls,
  facts: {
    ...leftOut.facts,
    sweepReplica: "the check file gives the one replica the lease from the start, while the loop takes it only at its first pass",
  },
};

describe.each(floorBackends)("an upload for a person's visit under the reap on $name", (backend) => {
  const { waiting, upload, read, close } = reapTables(backend);

  afterAll(close);
  testModel({ checkFile: new URL("reap.maude", import.meta.url), module: "SWEEP-REAP-REPLAY", requests: ["sweepUploadLeft"], leftOut: reapLeftOut }, waiting, read);
  testModel({ checkFile: new URL("upload.maude", import.meta.url), module: "SWEEP-UPLOAD-REPLAY", requests: ["sweepUploadLeft"], leftOut }, upload, read);
});
