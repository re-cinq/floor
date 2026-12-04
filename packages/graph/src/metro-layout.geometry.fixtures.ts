import type { AssemblyLineDefinition } from "./assembly-line-definition";
import { codeReviewDefinition, featurePlanningDefinition, implementationDefinition, singleReviewDefinition } from "./definition.fixtures";

export interface MetroCase {
  name: string;
  definition: AssemblyLineDefinition;
  boxAspect: number;
  compactStops: boolean;
}

const lines = [
  { line: "single-review", definition: singleReviewDefinition },
  { line: "implementation", definition: implementationDefinition },
  { line: "feature-planning", definition: featurePlanningDefinition },
  { line: "code-review", definition: codeReviewDefinition },
];

/** Every fixture line at every box aspect, with and without compact stops. */
export const metroCases: MetroCase[] = lines.flatMap(({ line, definition }) =>
  [1, 2, 4].flatMap((boxAspect) =>
    [false, true].map((compactStops) => ({ name: `${line} aspect ${boxAspect}${compactStops ? " compact" : ""}`, definition, boxAspect, compactStops })),
  ),
);

const none = { crossings: 0, uselessTurns: 0 };

/** Crossings and useless turns measured on today's layout; any change, better or worse, is a decision. */
export const pinnedCounts: Record<string, { crossings: number; uselessTurns: number }> = {
  ...Object.fromEntries(
    ["single-review", "implementation"].flatMap((line) => [1, 2, 4].flatMap((aspect) => [`${line} aspect ${aspect}`, `${line} aspect ${aspect} compact`])).map((name) => [name, none]),
  ),
  "feature-planning aspect 1": { crossings: 3, uselessTurns: 4 },
  "feature-planning aspect 2": { crossings: 1, uselessTurns: 1 },
  "feature-planning aspect 4": { crossings: 3, uselessTurns: 3 },
  "feature-planning aspect 1 compact": { crossings: 3, uselessTurns: 4 },
  "feature-planning aspect 2 compact": { crossings: 1, uselessTurns: 1 },
  "feature-planning aspect 4 compact": { crossings: 3, uselessTurns: 3 },
  "code-review aspect 1": { crossings: 3, uselessTurns: 2 },
  "code-review aspect 2": { crossings: 3, uselessTurns: 2 },
  "code-review aspect 4": { crossings: 5, uselessTurns: 2 },
  "code-review aspect 1 compact": { crossings: 3, uselessTurns: 2 },
  "code-review aspect 2 compact": { crossings: 3, uselessTurns: 2 },
  "code-review aspect 4 compact": { crossings: 5, uselessTurns: 2 },
};

/** Main hops that drop to the next band out of a compact stop and so go round its title; any new one is a decision. Cases not listed have none. */
export const compactStopDropsPinned: Record<string, number> = {
  "implementation aspect 2 compact": 1,
  "feature-planning aspect 1 compact": 1,
  "feature-planning aspect 4 compact": 1,
};
