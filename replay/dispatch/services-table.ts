// From each rule of services.maude to the step of the replay that does it. Every replay starts on a floor and a station of its own.
import type { FloorBackend } from "../floor.js";
import { ServicesReplay, type Visit } from "./services-replay.js";

type Open = (visitDispatch: [Visit, string][], run: [string, string, unknown][], answersUnlisted: string[]) => Promise<void>;

export function servicesTable(backend: FloorBackend) {
  let replay: ServicesReplay | undefined;

  const close = async () => {
    await replay?.close();
    replay = undefined;
  };

  const open: Open = async (visitDispatch, run, answersUnlisted) => {
    await close();
    const [visit, standing] = visitDispatch[0]!;

    replay = await ServicesReplay.open(backend, { visit, standing, unlisted: answersUnlisted.length > 0, cancelled: run[0]![2] !== "open" });
  };

  return { close, read: () => replay!.read(), ...worldsOf(open, () => replay!) };
}

function worldsOf(open: Open, replay: () => ServicesReplay) {
  const claim = () => replay().claim();
  const stops = () => replay().stop();
  const losesFloor = () => replay().losesFloor();
  const startListed = (visitDispatch: [Visit, string][], run: [string, string, unknown][]) => open(visitDispatch, run, []);
  // The SDK claims a dispatch and an abort by one call, which takes whichever waits.
  const shared = { "dispatch-worker-claims": claim, "abort-service-acks": claim, "dispatch-service-stops": stops };
  const atWork = { ...shared, "dispatch-service-loses-floor": losesFloor, "dispatch-launch-fails-back": losesFloor };
  const { returning, refused } = handlerSteps(replay);

  return {
    returning: { start: startListed, ...atWork, ...returning },
    refused: { start: open, ...atWork, ...refused },
    aborting: { start: startListed, "abort-service-acks": claim, "dispatch-service-stops": stops },
  };
}

/** The steps in which the handler of the station ends the visit in hand. */
function handlerSteps(replay: () => ServicesReplay) {
  const returns = () => replay().handlerReturns();
  const throws = () => replay().handlerThrows();
  const answersUnlisted = () => replay().handlerAnswersUnlisted();

  return {
    returning: { "dispatch-service-runs-handler": returns, "dispatch-service-handler-throws": throws },
    refused: { "dispatch-service-report-is-refused": answersUnlisted },
  };
}
