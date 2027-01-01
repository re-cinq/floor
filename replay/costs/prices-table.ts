// From each rule that fires in prices.maude, later-price.maude and open-price.maude to the step of the replay that does it.
import type { FloorBackend } from "../floor.js";
import { PricesReplay, type Call, type Given, type ModelVisit } from "./prices-replay.js";

export function pricesReplays(backend: FloorBackend) {
  let replay: PricesReplay;

  const opens = (opened: PricesReplay) => {
    replay = opened;
  };

  const current = () => replay;

  return { ...openings(backend, opens), read: () => replay.read(), calls: callSteps(current), prices: priceSteps(current) };
}

function openings(backend: FloorBackend, opens: (replay: PricesReplay) => void) {
  const open = async (given: Given) => opens(await PricesReplay.open(backend, given));
  const ended = async (costPriceLeft: string[]) => opens(await PricesReplay.ended(backend, costPriceLeft));
  const unpriced = async (costCallLeft: Call[], settledReportLeft: string[], costPriceLeft: string[]) => opens(await PricesReplay.unpriced(backend, { costCallLeft, settledReportLeft }, costPriceLeft));

  return { open, ended, unpriced };
}

function callSteps(replay: () => PricesReplay) {
  const calls = (call: ModelVisit, model: string, word: string) => replay().callModel(call, model, word);
  const succeeds = () => replay().report("success");
  const fails = () => replay().report("failed");

  return { "cost-model-call-recorded": calls, "report-arrives-on-settled-run": succeeds, "report-fails-on-settled-run": fails };
}

function priceSteps(replay: () => PricesReplay) {
  const states = (model: string) => replay().statePrice(model);

  return { "cost-definition-states-price": states };
}
