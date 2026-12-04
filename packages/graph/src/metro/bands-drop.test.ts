import { describe, expect, it } from "vitest";
import { gridCardSize, lineOf, requestFor } from "./bands.fixtures";
import { placedAt } from "./band-station";
import { placeBands } from "./bands";

describe("placeBands side cards beside the drop", () => {
  it("keeps the card pushed east for the 96 px gap 36 px clear of the drop, at x 420", () => {
    const ids = ["a", "b", "c", "d", "west", "pushed"];
    const request = requestFor({
      definition: lineOf("pushed-onto-drop", ids, [
        { from: "a", to: "b", on: "success" },
        { from: "b", to: "c", on: "success" },
        { from: "c", to: "d", on: "success" },
        { from: "a", to: "west", on: "failed" },
        { from: "a", to: "pushed", on: "failed" },
        { from: "b", to: "pushed", on: "failed" },
        { from: "c", to: "pushed", on: "failed" },
      ]),
      main: ["a", "b", "c", "d"],
      sizes: new Map(ids.map((id) => [id, gridCardSize])),
      bandCount: 2,
      sideBands: new Map([["west", 0], ["pushed", 0]]),
    });
    const placement = placeBands(request);
    const { x: dropX } = placedAt(placement, "b");
    const { x: westX } = placedAt(placement, "west");
    const { x: pushedX } = placedAt(placement, "pushed");

    expect({ clearOfDrop: pushedX - 72 - dropX, apartFromFirst: pushedX - 72 - (westX + 72) }).toEqual({ clearOfDrop: 36, apartFromFirst: 204 });
  });
});

describe("placeBands band direction", () => {
  it("runs the third band west to east again, f east of e and e under d, for 6 stations in 3 bands", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const request = requestFor({
      definition: lineOf("three-bands", ids, ids.slice(1).map((to, index) => ({ from: ids[index], to, on: "success" }))),
      main: ids,
      sizes: new Map(ids.map((id) => [id, gridCardSize])),
      bandCount: 3,
    });
    const placement = placeBands(request);
    const { x: dX } = placedAt(placement, "d");
    const { x: eX, band: eBand } = placedAt(placement, "e");
    const { x: fX } = placedAt(placement, "f");

    expect({ eBand, eUnderD: eX === dX, fEastOfE: fX > eX }).toEqual({ eBand: 2, eUnderD: true, fEastOfE: true });
  });
});
