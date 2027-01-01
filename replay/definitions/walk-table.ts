// From each rule of deleting.maude, visits.maude and refused-opens.maude to the step of the replay that does it. A delete and its refusal are one call.
import type { FloorBackend } from "../floor.js";
import { WalkReplay, type Given, type Named, type StationName } from "./walk-replay.js";

export function walkReplays(backend: FloorBackend) {
  let replay: WalkReplay;

  const open = async (given: Partial<Given>) => {
    replay = await WalkReplay.open(backend, { ...NOTHING, ...given });
  };

  // testModel reads the facts to hand over from the names of the parameters.
  // eslint-disable-next-line max-params
  const deletes = (startArrived: string[], stationLatest: Latest<StationName>, definitionLatest: Latest<Named>, stationDeleteAsked: StationName[], definitionDeleteAsked: Named[], definitionRestoreAsked: Named[], descriptionPutAsked: StationName[]) =>
    open({ startArrived, stations: stationLatest.map(([id]) => id), unpublished: stationLatest.filter(([, latest]) => latest === 1).map(([id]) => id), definitions: definitionLatest.map(([id]) => id), stationDeleteAsked, definitionDeleteAsked, definitionRestoreAsked, descriptionPutAsked });

  return { open, deletes, read: () => replay.read(), steps: steps(() => replay) };
}

type Latest<Name> = [Name, number][];

const NOTHING: Given = {
  walking: false,
  startArrived: [],
  idleRun: [],
  stations: [],
  unpublished: [],
  definitions: [],
  shopRun: false,
  variantInDefinition: false,
  unnamedAgent: false,
  archivedStations: [],
  settledReportLeft: [],
  stationDeleteAsked: [],
  definitionDeleteAsked: [],
  definitionRestoreAsked: [],
  descriptionPutAsked: [],
  definitionPutAsked: [],
  variantPutAsked: [],
};

function steps(replay: () => WalkReplay) {
  return { deleting: deletingSteps(replay), walking: walkingSteps(replay), opening: openingSteps(replay) };
}

function openingSteps(replay: () => WalkReplay) {
  const begins = () => replay().begin();

  return { "start-begins-run": begins };
}

function deletingSteps(replay: () => WalkReplay) {
  const deleteStation = (station: StationName) => replay().deleteStation(station);
  const deleteDefinition = (definition: Named) => replay().deleteDefinition(definition);
  const restore = (definition: Named) => replay().restore(definition);
  const reword = (station: StationName) => replay().reword(station);
  const publish = (station: StationName) => replay().publish(station);

  return {
    "definitions-station-is-archived": deleteStation,
    "definitions-definition-is-archived": deleteDefinition,
    "definitions-delete-is-refused": deleteDefinition,
    "definitions-archived-definition-is-put": restore,
    "definitions-description-is-reworded": reword,
    "contract-station-version-is-published": publish,
  };
}

function walkingSteps(replay: () => WalkReplay) {
  const succeeds = () => replay().report("success");
  const fails = () => replay().report("failed");
  const producesDraftOnly = () => replay().report("success", { draft: "text" });
  const cancels = () => replay().cancel();
  const putVariant = (definition: Named) => replay().putVariant(definition);
  const putWithoutVariants = (definition: Named) => replay().putWithoutVariants(definition);

  return {
    "definitions-variant-is-put": putVariant,
    "definitions-body-without-variants-is-put": putWithoutVariants,
    "first-reports-success": succeeds,
    "report-arrives-on-settled-run": succeeds,
    "next-node-cannot-open": producesDraftOnly,
    "first-fails-and-is-tried-again": fails,
    "first-fails-past-iteration-max": fails,
    "second-reports-success": succeeds,
    "second-reports-failed": fails,
    "report-fails-on-settled-run": fails,
    "person-cancels-run": cancels,
  };
}
