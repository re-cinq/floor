// The order Postgres's `collate "C"` gives text, for the in-memory stores to sort the way the queries do.

import type { MetricLabels } from "./metrics-sql.js";

const LAST_BMP_POINT = 0xffff;
const SURROGATE_PAIR_LENGTH = 2;

/** By code point, the order of `collate "C"`. */
export function compareText(left: string, right: string): number {
  let index = 0;

  while (index < left.length && index < right.length) {
    const leftPoint = left.codePointAt(index)!;
    const rightPoint = right.codePointAt(index)!;

    if (leftPoint !== rightPoint) return leftPoint - rightPoint;
    index += leftPoint > LAST_BMP_POINT ? SURROGATE_PAIR_LENGTH : 1;
  }

  return left.length - right.length;
}

/** The first of the named labels the two differ in decides. */
export function compareByLabels(left: MetricLabels, right: MetricLabels, labelNames: string[]): number {
  const differing = labelNames.find((name) => left[name] !== right[name]);

  return differing === undefined ? 0 : compareText(left[differing]!, right[differing]!);
}
