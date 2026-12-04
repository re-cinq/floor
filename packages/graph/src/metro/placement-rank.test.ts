import { describe, expect, it } from "vitest";
import { bestPlacementOf, rankedPlacementsOf, type PlacementScore } from "./placement-rank";

const flawless: PlacementScore = { unlabelled: 0, linesThroughCards: 0, crossings: 0, uselessTurns: 0, bentMainHops: 0, wire: 0 };

function scoreWith(overrides: Partial<PlacementScore>): PlacementScore {
  return { ...flawless, ...overrides };
}

describe("bestPlacementOf", () => {
  it("picks the placement with 0 lines through cards over one with fewer crossings", () => {
    const fewerCrossings = scoreWith({ linesThroughCards: 2, wire: 100 });
    const fewerCardLines = scoreWith({ crossings: 5, uselessTurns: 3, wire: 900 });

    expect(bestPlacementOf([fewerCrossings, fewerCardLines])).toBe(fewerCardLines);
  });

  it("picks 0 unlabelled lines over 1 even when lines through cards, crossings, useless turns and wire are worse", () => {
    const oneUnlabelled = scoreWith({ unlabelled: 1, wire: 100 });
    const allLabelled = scoreWith({ linesThroughCards: 1, crossings: 5, uselessTurns: 5, wire: 900 });

    expect(bestPlacementOf([oneUnlabelled, allLabelled])).toBe(allLabelled);
  });

  const tieBreakRows: { name: string; loser: PlacementScore; winner: PlacementScore }[] = [
    {
      name: "picks 1 crossing over 3 when lines through cards tie at 0",
      loser: scoreWith({ crossings: 3, wire: 100 }),
      winner: scoreWith({ crossings: 1, uselessTurns: 4, wire: 900 }),
    },
    {
      name: "picks 1 useless turn over 4 when lines through cards and crossings tie at 0 and 2",
      loser: scoreWith({ crossings: 2, uselessTurns: 4, wire: 100 }),
      winner: scoreWith({ crossings: 2, uselessTurns: 1, wire: 900 }),
    },
    {
      name: "picks wire 120 over 480 when lines through cards, crossings and useless turns tie",
      loser: scoreWith({ crossings: 2, uselessTurns: 1, wire: 480 }),
      winner: scoreWith({ crossings: 2, uselessTurns: 1, wire: 120 }),
    },
    {
      name: "picks 0 bent main hops over 1 when lines through cards, crossings and useless turns tie at 0, 2 and 1",
      loser: scoreWith({ crossings: 2, uselessTurns: 1, bentMainHops: 1, wire: 100 }),
      winner: scoreWith({ crossings: 2, uselessTurns: 1, bentMainHops: 0, wire: 900 }),
    },
    {
      name: "picks 1 useless turn over 3 even when it has 2 bent main hops against 0",
      loser: scoreWith({ uselessTurns: 3, bentMainHops: 0, wire: 100 }),
      winner: scoreWith({ uselessTurns: 1, bentMainHops: 2, wire: 900 }),
    },
  ];

  it.each(tieBreakRows)("$name", ({ loser, winner }) => {
    expect(bestPlacementOf([loser, winner])).toBe(winner);
  });

  it("keeps the first of two placements with identical scores", () => {
    const score = scoreWith({ crossings: 2, uselessTurns: 1, wire: 120 });
    const firstPlacement = { ...score, name: "first" };
    const secondPlacement = { ...score, name: "second" };

    expect(bestPlacementOf([firstPlacement, secondPlacement])).toBe(firstPlacement);
  });
});

describe("rankedPlacementsOf", () => {
  it("lists flawless first, unlabelled last and keeps the earlier of two tied placements first", () => {
    const unlabelled = { ...scoreWith({ unlabelled: 1 }), name: "unlabelled" };
    const tiedEarlier = { ...scoreWith({ crossings: 1, wire: 10 }), name: "tiedEarlier" };
    const flawlessPlacement = { ...flawless, name: "flawless" };
    const tiedLater = { ...scoreWith({ crossings: 1, wire: 10 }), name: "tiedLater" };

    expect(rankedPlacementsOf([unlabelled, tiedEarlier, flawlessPlacement, tiedLater])).toEqual([
      flawlessPlacement,
      tiedEarlier,
      tiedLater,
      unlabelled,
    ]);
  });
});
