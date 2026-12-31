import { afterAll, describe } from "vitest";
import { testModel } from "@re-cinq/spec-proof/vitest";
import { floorBackends } from "../floor.js";
import { fallbackTable } from "./fallback-table.js";

describe.each(floorBackends)("the second run of an agent with a model fallback, on $name", (backend) => {
  const { table, read } = fallbackTable(backend);

  afterAll(() => backend.close());

  testModel({ checkFile: new URL("fallback.maude", import.meta.url), module: "AGENT-PODS-FALLBACK-REPLAY", requests: ["sinkRepeatLeft", "recordOf"] }, table, read);
});
