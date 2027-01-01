import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { visitsTable } from "./visits-table.js";

const REPORT = "what a report does to the walk is no rule of the secrets spec; replay/routing/outside replays it";
const CANNOT_OPEN = "the one line of this replay ends at its first node, so no node is there to open; replay/security/git-credential compares the step";

const leftOut = {
  rules: { "first-reports-success": REPORT, "first-fails-and-is-tried-again": REPORT, "next-node-cannot-open": CANNOT_OPEN },
};

describe.each(floorBackends)("a visit that names a secret, on $name", (backend) => {
  const { table, read, close } = visitsTable(backend);

  afterAll(async () => {
    await close();
    await backend.close();
  });
  testModel({ checkFile: new URL("visits.maude", import.meta.url), module: "SECRETS-VISITS-REPLAY", leftOut }, table, read);
});
