import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { pricesReplays } from "./prices-table.js";

afterAll(() => Promise.all(floorBackends.map((backend) => backend.close())));

describe.each(floorBackends)("a price stated after the visit ended, on $name", (backend) => {
  const { ended, read, prices } = pricesReplays(backend);
  const start = (costPriceLeft: string[]) => ended(costPriceLeft);

  testModel({ checkFile: new URL("later-price.maude", import.meta.url), module: "COSTS-LATER-PRICE-REPLAY" }, { start, ...prices }, read);
});
