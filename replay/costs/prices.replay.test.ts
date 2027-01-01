import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { pricesReplays } from "./prices-table.js";
import type { Call } from "./prices-replay.js";

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("the price of an agent visit's calls, on $name", (backend) => {
  const { open, read, calls } = pricesReplays(backend);
  const start = (costCallLeft: Call[], costPriceStated: string[], settledReportLeft: string[]) => open({ costCallLeft, costPriceStated, settledReportLeft });

  testModel({ checkFile: new URL("prices.maude", import.meta.url), module: "COSTS-PRICES-REPLAY" }, { start, ...calls }, read);
});
