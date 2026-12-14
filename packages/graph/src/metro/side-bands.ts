// Which band each side station of the metro map is assigned to, for every way of assigning them.
import type { AssemblyLineDefinition } from "../assembly-line-definition.js";
import { splitEvenly } from "./bands.js";

/** Every assignment of the side stations to bands. */
export function sideBandsOf(sideIds: readonly string[], bandCount: number): Map<string, number>[] {
  const allBands = [...Array(bandCount).keys()];

  return assignmentsOf(sideIds, sideIds.map(() => allBands));
}

/** What to assign: the stubbed line, its main path in order, the side stations, and how many bands. */
export interface SideBandsRequest {
  readonly stubbed: AssemblyLineDefinition;
  readonly main: readonly string[];
  readonly sideIds: readonly string[];
  readonly bandCount: number;
}

/** How many assignments are tried in full: it keeps every real line's search as it is (code-review has 81). */
const ASSIGNMENT_LIMIT = 1024;

/** Every assignment while there are at most the limit; above it, side stations keep only the bands of their main-path neighbours, then only the first of those. */
export function limitedSideBandsOf({ stubbed, main, sideIds, bandCount }: SideBandsRequest): Map<string, number>[] {
  if (bandCount ** sideIds.length <= ASSIGNMENT_LIMIT) return sideBandsOf(sideIds, bandCount);

  const neighbourBands = sideIds.map((sideId) => neighbourBandsOf(sideId, { stubbed, main, bandCount }));
  const assignmentCount = neighbourBands.reduce((count, bands) => count * bands.length, 1);

  return assignmentsOf(sideIds, assignmentCount <= ASSIGNMENT_LIMIT ? neighbourBands : neighbourBands.map((bands) => bands.slice(0, 1)));
}

/** The bands of the main stations the side station shares a line with, in either direction, or band 0 when it has none. */
function neighbourBandsOf(sideId: string, { stubbed, main, bandCount }: Omit<SideBandsRequest, "sideIds">): number[] {
  const mainBands = splitEvenly(main, bandCount);
  const neighbourIds = stubbed.edges.flatMap(({ from, to }) => [from === sideId ? to : "", to === sideId ? from : ""]);
  const bands = mainBands.flatMap((ids, band) => (ids.some((id) => neighbourIds.includes(id)) ? [band] : []));

  return bands.length ? bands : [0];
}

/** Every assignment of each side station to one of its own bands, the first station varying slowest. */
function assignmentsOf(sideIds: readonly string[], bandsOfEach: readonly (readonly number[])[]): Map<string, number>[] {
  return sideIds.reduce(
    (partials, sideId, index) => partials.flatMap((partial) => bandsOfEach[index].map((band) => new Map(partial).set(sideId, band))),
    [new Map<string, number>()],
  );
}
