import { enforce } from "@re-cinq/floor-assembly-lines";
import type { Run } from "./types.js";

export interface SettleInput {
  runId: string;
  outcome: string;
  reason: string | null;
  now: Date;
}

export type SettledFields = Pick<Run, "outcome" | "reason" | "finishedAt">;

export function settled(run: SettledFields, settle: SettleInput): SettledFields {
  enforce(!run.finishedAt, `run "${settle.runId}" is already finished`);

  return { outcome: settle.outcome, reason: settle.reason, finishedAt: settle.now };
}

export function reopened(run: SettledFields): SettledFields | null {
  return run.finishedAt ? { outcome: null, reason: null, finishedAt: null } : null;
}
