// Which of several candidate placements of a drawing reads best.

/** What a placement costs, each key outranking the ones after it, unlabelled lines (no room for their label) first, main hops not drawn straight just before wire. */
export interface PlacementScore {
  unlabelled: number;
  linesThroughCards: number;
  crossings: number;
  uselessTurns: number;
  bentMainHops: number;
  wire: number;
}

/** The score keys in rank order. */
const RANK_ORDER = ["unlabelled", "linesThroughCards", "crossings", "uselessTurns", "bentMainHops", "wire"] as const satisfies readonly (keyof PlacementScore)[];

/** The placement with the lowest score. */
export function bestPlacementOf<Placement extends PlacementScore>(placements: readonly Placement[]): Placement {
  return placements.reduce((best, candidate) => (outranks(candidate, best) ? candidate : best));
}

/** The placements from the lowest score to the highest, the earlier first on ties. */
export function rankedPlacementsOf<Placement extends PlacementScore>(placements: readonly Placement[]): Placement[] {
  return [...placements].sort((first, second) => Number(outranks(second, first)) - Number(outranks(first, second)));
}

/** Whether the first score is lower on the first key where the two differ. */
function outranks(candidate: PlacementScore, best: PlacementScore): boolean {
  const decidingKey = RANK_ORDER.find((key) => candidate[key] !== best[key]);

  return decidingKey !== undefined && candidate[decidingKey] < best[decidingKey];
}
