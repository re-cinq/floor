interface OutcomeClaim {
  nodeId: string;
  stationId: string;
  outcomes: readonly string[];
  outcome: string;
}

/** Why a node cannot report an outcome, or undefined when it can: `failed` always, any other only when the station lists it. */
export function outcomeRefusalOf({ nodeId, stationId, outcomes, outcome }: OutcomeClaim): string | undefined {
  return outcome === "failed" || outcomes.includes(outcome) ? undefined : `${nodeId} cannot report ${outcome}: its station ${stationId} has the outcomes ${outcomes.join(", ")}`;
}
