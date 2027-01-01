// The start functions of the two visit replays. testModel reads the facts to hand over from the names of the parameters, which differ between the two.
/* eslint-disable max-params */
import type { Given, ModelVisit, Named, StationName } from "./walk-replay.js";

type Latest<Name> = [Name, number][];
type Open = (given: Partial<Given>) => Promise<void>;

const common = (visit: unknown[], stationLatest: Latest<StationName>, definitionLatest: Latest<Named>, settledReportLeft: string[]): Partial<Given> => ({
  walking: visit.length > 0,
  stations: stationLatest.map(([id]) => id),
  definitions: definitionLatest.map(([id]) => id),
  settledReportLeft,
});

export const visitsStart = {
  puts:
    (open: Open) =>
    (visit: [ModelVisit, string][], stationLatest: Latest<StationName>, definitionLatest: Latest<Named>, settledReportLeft: string[], runRepo: unknown[], definitionVariant: unknown[], variantPutAsked: Given["variantPutAsked"], definitionPutAsked: Given["definitionPutAsked"]) =>
      open({ ...common(visit, stationLatest, definitionLatest, settledReportLeft), shopRun: runRepo.length > 0, variantInDefinition: definitionVariant.length > 0, variantPutAsked, definitionPutAsked }),
  kept:
    (open: Open) =>
    (visit: [ModelVisit, string][], stationLatest: Latest<StationName>, definitionLatest: Latest<Named>, settledReportLeft: string[], definitionVariant: unknown[], stationArchived: StationName[]) =>
      open({ ...common(visit, stationLatest, definitionLatest, settledReportLeft), variantInDefinition: definitionVariant.length > 0, archivedStations: stationArchived }),
};
