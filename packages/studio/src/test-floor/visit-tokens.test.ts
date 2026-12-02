import { describe, expect, it } from "vitest";
import { createVisitTokens } from "./visit-tokens.js";

describe("visit tokens", () => {
  it("resolves the never-minted token deadbeef to no visit", () => {
    const visitTokens = createVisitTokens(() => "c0ffee");
    visitTokens.mint("visit-1");

    expect(visitTokens.visitOf("deadbeef")).toBeUndefined();
  });

  it("resolves aa11 to visit-1 and bb22 to visit-2, the visits they were minted for", () => {
    const hexes = ["aa11", "bb22"];
    const visitTokens = createVisitTokens(() => hexes.shift() ?? "");
    visitTokens.mint("visit-1");
    visitTokens.mint("visit-2");

    expect([visitTokens.visitOf("aa11"), visitTokens.visitOf("bb22")]).toEqual(["visit-1", "visit-2"]);
  });
});
