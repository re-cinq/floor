import { describe, expect, it } from "vitest";
import { ARM_PALETTE_SIZE, armColoursOf } from "./arm-colour";

describe("armColoursOf", () => {
  it("gives each arm the variable of its place in file order, wrapping after the palette", () => {
    const arms = [...Array(ARM_PALETTE_SIZE + 1).keys()].map((index) => `arm-${index}`);
    const colours = armColoursOf(arms);

    expect([colours["arm-0"], colours["arm-1"], colours[`arm-${ARM_PALETTE_SIZE}`]]).toEqual(["var(--chart-arm-1)", "var(--chart-arm-2)", "var(--chart-arm-1)"]);
  });
});
