import type { FloorVisits } from "./floor-brief-route.js";
import type { TestRunSession } from "./test-run-session.js";

export const floorVisitsOf = (testRuns: ReadonlyMap<string, TestRunSession>): FloorVisits => ({
  visitOf: (floorVisitId) => {
    for (const session of testRuns.values()) {
      const found = session.floorVisit(floorVisitId);

      if (found) return found;
    }

    return undefined;
  },
});
