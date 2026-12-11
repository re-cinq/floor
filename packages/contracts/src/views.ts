// A row, declared once and read two ways: `Time` is a Date in the store that keeps it and an ISO string on the wire, which is the only difference between them.
import type { AgentSettings, Brief, Item, Report } from "./definitions.js";

export interface RunFields<Time> {
  id: string;
  lineId: string;
  lineHash: string;
  repo: string | null;
  /** The repository whose own version of the line this run is on; absent for a run on the floor-wide version. */
  lineScope?: string;
  subjectKey: string | null;
  startItems: Record<string, Item>;
  outcome: string | null;
  reason: string | null;
  createdAt: Time;
  finishedAt: Time | null;
}

export interface VisitFields<Time> {
  id: string;
  runId: string;
  nodeId: string;
  iteration: number;
  stationHash: string | null;
  agentDefinitionHash: string | null;
  brief: Brief;
  report: Report | null;
  worker: string | null;
  requestedBy: string | null;
  /** Which item of a fan-out this visit is the body for; null on an ordinary visit. */
  branch: number | null;
  deadline: Time | null;
  /** When the visit opened: the row's creation. */
  openedAt: Time;
  /** When its report landed, or it was cancelled; null while it is open. */
  finishedAt: Time | null;
  /** The previous visit's sessionRef, for an executor restoring a conversation. Beyond the public Brief a station author sees: this is the executor's own lookup, resolved once so it is not repeated. */
  resumedFrom: string | null;
  /** The resolved agent settings bundle, for an executor building the CR. */
  agentSettings: AgentSettings | null;
}

export interface FloorEventFields<Time> {
  id: string;
  name: string;
  payload: unknown;
  dedupeKey: string | null;
  tags: string[];
  runId: string | null;
  availableAt: Time;
  createdAt: Time;
  claimedAt: Time | null;
  claimedBy: string | null;
  ackedAt: Time | null;
  attempts: number;
  lastError: string | null;
  deadAt: Time | null;
  droppedAt: Time | null;
}

/** `produced`, `session` and `fallback` are the sink's own notes on a visit still running (`fallback`: the agent CLI failed and the run restarted on its fallback model; its presence means the next end is final); only the first three may be posted. */
export type RecordKind = "log" | "turn" | "llm_call" | "produced" | "session" | "fallback";

export interface StationRunRecordFields<Time> {
  visitId: string;
  kind: RecordKind;
  seq: number;
  body: unknown;
  occurredAt: Time;
}

export interface DefinitionRowFields<Body, Time> {
  kind: string;
  id: string;
  hash: string;
  body: Body;
  archivedAt: Time | null;
  createdBy: string | null;
  createdAt: Time;
}

export interface CostsRow {
  key: string | null;
  costUsd: number;
  tokensIn: number;
  tokensOut: number;
  /** Grouped by model, a visit is counted under each model it called. */
  visits: number;
  visitsMissingCost: number;
  /** The models that counted tokens in these visits and had no price stated, so their part is not in the cost. */
  unpriced: string[];
}

/** The last claim a worker made with this tag, GET /workers. */
export interface WorkerClaimFields<Time> {
  tag: string;
  claimedBy: string;
  lastClaimAt: Time;
}

export type RunView = RunFields<string>;
export type WorkerClaimView = WorkerClaimFields<string>;
export type VisitView = VisitFields<string>;
export type FloorEventView = FloorEventFields<string>;
export type StationRunRecordView = StationRunRecordFields<string>;
export type DefinitionRowView<Body> = DefinitionRowFields<Body, string>;

// snake_case is how an agent's transcript names its counts, a third-party shape rather than ours to rename.
/* eslint-disable @typescript-eslint/naming-convention */
export interface TokenCounts {
  input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  output_tokens?: number;
}

/** What an agent counted for a visit and what it cost; every part is absent when the agent did not state it. */
export interface VisitCost {
  costUsd?: number | null;
  durationMs?: number;
  turns?: number;
  usage?: TokenCounts;
  models?: Record<string, TokenCounts & { cost_usd?: number }>;
  unpriced?: string[];
}
/* eslint-enable @typescript-eslint/naming-convention */

/** One frame of `GET /assembly-runs/:id/live`. Every frame but `unsupported` carries the `seq` to come back with. */
export type LiveFrame =
  | { type: "record"; seq: number; visitId: string; nodeId: string; iteration: number; record: StationRunRecordView }
  | { type: "visit_opened" | "visit_claimed" | "visit_gave_up" | "visit_reported"; seq: number; visit: VisitView }
  | { type: "run_settled" | "run_reopened"; seq: number; run: RunView }
  | { type: "caught_up"; seq: number }
  | { type: "unsupported" };

/** One frame of `GET /assembly-runs/live`: ids only, the reader reads what they name; `resync` is the first frame of every connection and follows any gap. */
export type FloorFrame = { type: "run_started"; runId: string } | { type: "run_changed"; runId: string } | { type: "resync" };
