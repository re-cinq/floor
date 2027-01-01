import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { LATE_CANNOT_OPEN, NO_ARRIVED_START, WALK_COUNTS } from "../agent-pods/reasons.js";
import { floorBackends } from "../blobs/floor.js";
import { gitCredentialTable } from "./git-credential-table.js";

const leftOut = {
  facts: { startArrived: NO_ARRIVED_START, ...WALK_COUNTS },
  forbiddenCalls: LATE_CANNOT_OPEN,
};

describe.each(floorBackends)("the git credential of a visit while its run walks and ends, on $name", (backend) => {
  const { table, read, close } = gitCredentialTable(backend);

  afterAll(close);
  testModel({ checkFile: new URL("git-credentials.maude", import.meta.url), module: "SECURITY-GIT-CREDENTIAL-REPLAY", leftOut }, table, read);
});
