// Pure: what a visit's agent cost in money. An agent that says what it cost is believed. One that only counts is priced from the prices its agent definition states; the floor holds no price of its own.
import type { AgentSettings, ModelPrice } from "@floor/store";
import { costOfTokens, roundedUsd } from "@re-cinq/floor-pipeline";
import type { ModelCounts, ResultCost } from "./sink-event.js";

export interface Priced {
  costUsd?: number;
  /** The models that counted tokens and have no price stated, so their part of the cost is not in it. */
  unpriced?: string[];
  /** Each model's counts, with what it cost beside them where a price was stated. */
  models?: Record<string, ModelCounts>;
}

type Stated = Pick<AgentSettings, "model" | "prices"> | null;
type Prices = Partial<Record<string, ModelPrice>>;
type Counted = [model: string, counts: ModelCounts][];

export function pricedBy(stated: Stated, cost: ResultCost): Priced {
  if (cost.costUsd !== undefined) return { costUsd: cost.costUsd };
  const counted = Object.entries(cost.models ?? aloneOf(stated, cost.usage));
  const prices: Prices = stated?.prices ?? {};

  return { ...costIn(counted, prices), ...unpricedIn(counted, prices), ...(counted.length > 0 && { models: Object.fromEntries(counted.map((each) => costedAt(prices, each))) }) };
}

function costIn(counted: Counted, prices: Prices): Priced {
  const costs = counted.flatMap(([model, counts]) => costOf(prices[model], counts));

  return costs.length > 0 ? { costUsd: roundedUsd(sumOf(costs)) } : {};
}

function costedAt(prices: Prices, [model, counts]: Counted[number]): Counted[number] {
  const costs = costOf(prices[model], counts).map((cost) => ({ ...counts, cost_usd: roundedUsd(cost) }));

  return [model, costs.at(0) ?? counts];
}

function unpricedIn(counted: Counted, prices: Prices): Priced {
  const unpriced = counted.filter(([model]) => !prices[model]).map(([model]) => model);

  return unpriced.length > 0 ? { unpriced } : {};
}

// An agent that names no models counted for the one it was given.
function aloneOf(stated: Stated, usage: unknown): Record<string, ModelCounts> {
  const model = stated?.model;

  return model && isCounts(usage) ? { [model]: numbersOf(usage) } : {};
}

function isCounts(usage: unknown): usage is Record<string, unknown> {
  return typeof usage === "object" && usage !== null;
}

function numbersOf(usage: Record<string, unknown>): ModelCounts {
  const numbers = Object.entries(usage).filter((entry): entry is [string, number] => typeof entry[1] === "number");

  return Object.fromEntries(numbers);
}

function costOf(price: ModelPrice | undefined, counts: ModelCounts): number[] {
  return price ? [costOfTokens(price, counts)] : [];
}

function sumOf(costs: number[]): number {
  return costs.reduce((sum, cost) => sum + cost, 0);
}
