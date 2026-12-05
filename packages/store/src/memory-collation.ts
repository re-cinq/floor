// The order Postgres's `collate "C"` gives text, for the in-memory stores to sort the way the queries do.

import type { MetricLabels } from "./metrics-sql.js";

/** By code point, the order of `collate "C"`. */
export function compareText(left: string, right: string): number {
  if (left === right) return 0;

  return left < right ? -1 : 1;
}

/** The first of the named labels the two differ in decides. */
export function compareByLabels(left: MetricLabels, right: MetricLabels, labelNames: string[]): number {
  const differing = labelNames.find((name) => left[name] !== right[name]);

  return differing === undefined ? 0 : compareText(left[differing]!, right[differing]!);
}
