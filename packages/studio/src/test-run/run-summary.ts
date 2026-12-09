// The summary of a past run, from before the embedded floor, as run.json keeps it.
import type { Item } from "@re-cinq/floor-contracts";
import type { RunTotals } from "./totals.js";
import type { TestRunState } from "./test-run-state.js";

export interface RunSummary {
  line: string;
  startedAt: string;
  startItems: Record<string, Item>;
  status: TestRunState["status"];
  ending?: TestRunState["ending"];
  replayOf?: TestRunState["replayOf"];
  permission?: TestRunState["permission"];
  totals: RunTotals;
}
