// The record of a reported visit of a local test run, as visits/<id>/visit.json keeps it.
import type { VisitMode } from "./timeline.js";

export interface VisitRecord {
  id: string;
  node: string;
  station: string | null;
  iteration: number;
  mode: VisitMode;
  worker?: string;
  openedAt: string;
  reportedAt: string;
  durationMs: number;
  agentDurationMs?: number;
  costUsd?: number;
  outcome: string;
  produced?: Record<string, string>;
  error?: string;
  next?: string;
}

export function wallTimeOf(openedAt: string, reportedAt: string): number {
  return Date.parse(reportedAt) - Date.parse(openedAt);
}
