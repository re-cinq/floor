import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { pricesReplays } from "./prices-table.js";
import type { Call } from "./prices-replay.js";

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("a price stated while the visit is open, on $name", (backend) => {
  const { unpriced, read, calls, prices } = pricesReplays(backend);
  const start = (costCallLeft: Call[], settledReportLeft: string[], costPriceLeft: string[]) => unpriced(costCallLeft, settledReportLeft, costPriceLeft);

  testModel({ checkFile: new URL("open-price.maude", import.meta.url), module: "COSTS-OPEN-PRICE-REPLAY" }, { start, ...calls, ...prices }, read);
});
