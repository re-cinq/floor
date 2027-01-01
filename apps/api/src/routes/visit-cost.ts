// A visit's cost (docs/api_sketch.md, "Station runs"): what all its llm_call records state, added up.
import type { VisitCost } from "@re-cinq/floor-contracts";
import { roundedUsd } from "@re-cinq/floor-pipeline";

type Fields = Record<string, unknown>;

const COUNTED = ["costUsd", "durationMs", "turns"];
const IN_DOLLARS = ["costUsd", "cost_usd"];

export function visitCostOf(calls: unknown[]): VisitCost | null {
  if (calls.length === 0) return null;
  const bodies = calls.map(fieldsOf);
  const parts = {
    usage: totalsOf(bodies.map((body) => fieldsOf(body.usage))),
    models: modelTotalsOf(bodies.map((body) => fieldsOf(body.models))),
    unpriced: [...new Set(bodies.flatMap((body) => namesIn(body.unpriced)))],
  };
  const stated = Object.entries(parts).filter(([, part]) => Object.keys(part).length > 0);

  return { ...totalsOf(bodies, COUNTED), ...Object.fromEntries(stated) } as VisitCost;
}

function fieldsOf(value: unknown): Fields {
  return typeof value === "object" && value !== null ? (value as Fields) : {};
}

function namesIn(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((name): name is string => typeof name === "string") : [];
}

function totalsOf(records: Fields[], names = [...new Set(records.flatMap((record) => Object.keys(record)))]): Record<string, number> {
  const totals = names.flatMap((name): [string, number][] => {
    const stated = records.map((record) => record[name]).filter((value): value is number => typeof value === "number");

    return stated.length > 0 ? [[name, sumOf(name, stated)]] : [];
  });

  return Object.fromEntries(totals);
}

function sumOf(name: string, amounts: number[]): number {
  const sum = amounts.reduce((total, amount) => total + amount, 0);

  return IN_DOLLARS.includes(name) ? roundedUsd(sum) : sum;
}

function modelTotalsOf(models: Fields[]): Record<string, Record<string, number>> {
  const names = [...new Set(models.flatMap((byModel) => Object.keys(byModel)))];

  return Object.fromEntries(names.map((name) => [name, totalsOf(models.map((byModel) => fieldsOf(byModel[name])))]));
}
