// What the store keeps of how a run stopped, said as the models' facts: the outcome, and of an error whose reason it is.
import type { Run } from "@floor/store";

/** A walk that halts writes a reason naming its line, and the store's fail the refusal's own. */
type Stop = Pick<Run, "outcome" | "reason">;

const wasRefused = ({ outcome, reason }: Stop) => outcome === "error" && reason !== null && !reason.startsWith("AssemblyLine ");

export const refusedFacts = (runName: string, run: Stop) => ({ runRefused: wasRefused(run) ? [runName] : [] });

export const stopFacts = (runName: string, run: Stop) => ({ routingStopDone: run.outcome === "cancelled" || wasRefused(run) ? [runName] : [] });
