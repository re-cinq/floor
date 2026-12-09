import type { RunView } from "@re-cinq/floor-contracts";
import type { CostedVisit } from "@re-cinq/floor-client";

export const FOLDER = "/runs/review-loop-20261205-100000";

export const runView = (overrides: Partial<RunView> = {}): RunView => ({
  id: "run-1",
  lineId: "review-loop",
  lineHash: "line-hash",
  repo: null,
  subjectKey: null,
  startItems: { topic: { kind: "value", ref: "tides", by: "start" } },
  outcome: null,
  reason: null,
  createdAt: "2026-12-05T10:00:00.000Z",
  finishedAt: null,
  ...overrides,
});

export const visitView = (overrides: Partial<CostedVisit> = {}): CostedVisit => ({
  id: "visit-1",
  runId: "run-1",
  nodeId: "write",
  iteration: 1,
  stationHash: "station-hash",
  agentDefinitionHash: null,
  brief: { needs: {}, iteration: 1 },
  report: null,
  worker: null,
  requestedBy: null,
  branch: null,
  deadline: null,
  openedAt: "2026-12-05T10:00:01.000Z",
  finishedAt: null,
  resumedFrom: null,
  agentSettings: null,
  cost: null,
  ...overrides,
});
