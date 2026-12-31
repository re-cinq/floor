import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { tokensTable } from "./tokens-table.js";

describe.each(floorBackends)("the tokens of a visit whose agent names a model fallback, on $name", (backend) => {
  const { table, read } = tokensTable(backend);

  afterAll(() => backend.close());

  testModel({ checkFile: new URL("tokens.maude", import.meta.url), module: "SECURITY-TOKENS-REPLAY", requests: ["visitToken"] }, table, read);
});
