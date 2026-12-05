import type { Report } from "./types.js";
import { Refusal } from "@re-cinq/floor-assembly-lines";
import { toJsonForm } from "./json-form.js";

export type ReportedFields = { report: Report | null; worker: string | null; finishedAt: Date | null };
export type ReportWrite = { visitId: string; report: Report; worker?: string; now: Date };

// The incoming report is compared and stored in jsonb's JSON form, so both stores agree.
export function applyReport(stored: ReportedFields, write: ReportWrite): ReportedFields {
  const report = toJsonForm(write.report);
  if (!stored.report) return { report, worker: write.worker ?? null, finishedAt: write.now };
  requireEqualReport(write.visitId, stored.report, report);

  return { ...stored, worker: stored.worker ?? write.worker ?? null };
}

// Structural, not JSON.stringify: Postgres's jsonb does not preserve key insertion order, so two semantically equal reports can round-trip with their keys in a different order.
function requireEqualReport(visitId: string, stored: Report, attempted: Report): void {
  if (deepEqual(stored, attempted)) return;
  throw new Refusal(`visit "${visitId}" already has a different report`);
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (!isRecord(left) || !isRecord(right)) return false;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);

  if (leftKeys.length !== rightKeys.length) return false;

  return leftKeys.every((key) => deepEqual(left[key], right[key]));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
