import type { Point } from "./box.js";

/** The function with its result kept per points array, so a routed line is walked once however many later lines meet it. */
export function keptPerPoints<Context extends unknown[], Kept>(walk: (points: readonly Point[], ...context: Context) => Kept): (points: readonly Point[], ...context: Context) => Kept {
  const kept = new WeakMap<readonly Point[], Kept>();

  return (points, ...context) => {
    const known = kept.get(points);

    if (known) return known;

    const walked = walk(points, ...context);

    kept.set(points, walked);

    return walked;
  };
}
