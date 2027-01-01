import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { leaseTable } from "./lease-table.js";

describe.each(floorBackends)("the lease of the loop on $name", (backend) => {
  const { table, read, close } = leaseTable(backend);

  afterAll(close);
  testModel({ checkFile: new URL("lease.maude", import.meta.url), module: "EVENTS-LEASE-REPLAY" }, table, read);
});
