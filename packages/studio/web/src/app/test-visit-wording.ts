import type { LineView } from "@protocol";
import type { TestReadResult } from "@/socket/studio-connection";
import { isInProgress } from "./in-progress-counts";

export function outcomeWording(visit: { report: { outcome: string } | null; kind: string }, runStatus?: TestReadResult["status"], ending?: { outcome: string }): string {
  if (visit.report) return visit.report.outcome;
  if (runStatus === "stopped") return "stopped";
  if (isCancelled(runStatus, ending)) return "cancelled";

  return visit.kind === "agent" ? "running" : "waiting";
}

function isCancelled(runStatus: TestReadResult["status"] | undefined, ending: { outcome: string } | undefined): boolean {
  return runStatus === "settled" && ending?.outcome === "cancelled";
}

export function isCurrentVisit(visit: { report: unknown }, runStatus: TestReadResult["status"] | undefined): boolean {
  return !visit.report && isInProgress(runStatus);
}

export function costWording(costUsd: number | undefined): string {
  return costUsd === undefined ? "not stated" : `$${costUsd}`;
}

const MS_PER_SECOND = 1000;

export function timeWording(visit: { agentDurationMs?: number }): string {
  return visit.agentDurationMs === undefined ? "" : `${(visit.agentDurationMs / MS_PER_SECOND).toFixed(1)} s`;
}

interface Measured {
  agentDurationMs?: number;
  costUsd?: number;
}

const MICRO_DOLLARS_PER_DOLLAR = 1_000_000;

export function totalOf(visits: readonly Measured[]): Measured {
  const durations = visits.flatMap((visit) => visit.agentDurationMs ?? []);
  const costs = visits.flatMap((visit) => visit.costUsd ?? []);

  return {
    agentDurationMs: durations.length === 0 ? undefined : sum(durations),
    costUsd: costs.length === 0 ? undefined : Math.round(sum(costs) * MICRO_DOLLARS_PER_DOLLAR) / MICRO_DOLLARS_PER_DOLLAR,
  };
}

function sum(numbers: number[]): number {
  return numbers.reduce((total, value) => total + value, 0);
}

export function dispatchWording(dispatch: TestReadResult["visits"][number]["dispatch"]): string {
  if (!dispatch) return "";
  if (dispatch.gaveUp) return `${dispatch.tag} gave up: ${dispatch.gaveUp}`;
  if (dispatch.claimedBy) return `claimed by ${dispatch.claimedBy}`;

  return dispatch.claimedAt ? "claimed" : `waiting for ${dispatch.tag}`;
}

type Visit = TestReadResult["visits"][number];

export function visitTitleOf(visit: Pick<Visit, "nodeId" | "iteration">): string {
  return `${visit.nodeId}, round ${visit.iteration}`;
}

export function visitNumberOf(visit: Pick<Visit, "id"> & { label?: string }): number {
  return Number.parseInt(visit.label ?? visit.id, 10);
}

export function visitLabelOf(visit: Pick<Visit, "id" | "nodeId"> & { label?: string }): string {
  return `Visit ${visitNumberOf(visit)}, ${visit.nodeId}`;
}

export interface VisitFacts {
  role: string;
  station: string | undefined;
  round: string;
  description: string | undefined;
  floorVisit: string | undefined;
}

export function visitFactsOf(visit: Pick<Visit, "id" | "iteration"> & { label?: string }, station: Pick<LineView["nodes"][number], "station" | "description" | "kind">): VisitFacts {
  return {
    role: (station.kind && ROLE_WORDING[station.kind]) ?? "stand-in",
    station: station.station,
    round: `round ${visit.iteration}`,
    description: station.description,
    floorVisit: visit.label ? visit.id : undefined,
  };
}

const ROLE_WORDING: Record<string, string> = { agent: "agent", service: "worker" };

export function runRelative(folder: string | undefined, value: string): string {
  const prefix = `${folder}/`;

  return folder !== undefined && value.startsWith(prefix) ? value.slice(prefix.length) : value;
}

export function visitOf(state: TestReadResult | undefined, visitId: string | undefined): Visit | undefined {
  return state?.visits.find((candidate) => candidate.id === visitId);
}

export function latestVisitOf<Row extends Pick<Visit, "id" | "nodeId">>(visits: readonly Row[], nodeId: string): Row | undefined {
  return visits.findLast((candidate) => candidate.nodeId === nodeId);
}

export function nextVisitOf<Row extends Pick<Visit, "id" | "nodeId">>(visits: readonly Row[], visit: Pick<Visit, "id">, nextNode: string | undefined): Row | undefined {
  const afterIndex = visits.findIndex((candidate) => candidate.id === visit.id) + 1;

  return visits.slice(afterIndex).find((candidate) => candidate.nodeId === nextNode);
}

export function outcomeLineOf(outcome: string | undefined, description: string | undefined): string | undefined {
  return outcome && [outcome, description].filter(Boolean).join(" · ");
}

export function folderNameOf(folder: string): string {
  return folder.slice(folder.lastIndexOf("/") + 1);
}

export interface Mark {
  text: string;
  tone?: "danger";
}

const BYTES_PER_KIB = 1024;

export function givenMarkOf({ missing, binary, cut, size = 0 }: { missing?: true; binary?: true; cut?: true; size?: number }): Mark | undefined {
  if (missing) return { text: "missing", tone: "danger" };
  if (binary) return { text: `binary, ${sizeWording(size)}` };

  return cut ? { text: `cut at 64 KiB of ${sizeWording(size)}` } : undefined;
}

export function fileWording(size?: number): string {
  return size === undefined ? "file" : `file · ${sizeWording(size)}`;
}

export function sizeWording(bytes: number): string {
  return bytes < BYTES_PER_KIB ? `${bytes} B` : `${Math.round(bytes / BYTES_PER_KIB)} KiB`;
}
