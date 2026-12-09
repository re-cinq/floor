import { describe, expect, it } from "vitest";
import { storeHarnessNamesFor } from "./store-harness.fixtures.js";

describe("storeHarnessNamesFor", () => {
  it.each([
    { flag: undefined, names: ["memory"] },
    { flag: "", names: ["memory"] },
    { flag: "0", names: ["memory"] },
    { flag: "1", names: ["postgres", "memory"] },
  ])("returns $names when FLOOR_TEST_PG is $flag", ({ flag, names }) => {
    expect(storeHarnessNamesFor({ FLOOR_TEST_PG: flag })).toEqual(names);
  });
});
