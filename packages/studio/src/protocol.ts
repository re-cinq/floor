// Every frame between a client and the backend. No Node import here: a browser bundle takes this file, and the types of `view.ts`, which are erased.
import { z } from "zod";
import type { ItemKind, LineArgSpec, LineEdge, LineStart, StationKind, WorkerClaimView } from "@re-cinq/floor-contracts";
import type { Plan } from "@re-cinq/floor-pipeline";
import type { NodeEvents, PromptPlaceholders } from "@re-cinq/floor-assembly-lines";
import type { RunEnding } from "./run/run-records.js";
import type { RunPreview } from "./run/run-preview.js";
import type { CollectionView, NodeNeed, NodeProduce } from "./view.js";
import type { FolderListing } from "./folder-listing.js";
import type { EarlierAnswer } from "./test-run/earlier-answers.js";
import type { TestPreview } from "./test-run/test-preview.js";
import type { WhoAnswersRow } from "./test-run/who-answers.js";
import type { TestRunListing, TestRunState } from "./test-run/test-run-state.js";
import type { ReportAction, StandInAction } from "./test-run/stand-in-actions.js";
import type { VisitState } from "./test-run/test-visit.js";
import type { ModelRow } from "./model-row.js";

// One line of agent output; the private agent-runner declares the same shape.
export type RunLine = { stream: "stdout" | "stderr"; text: string };
export type { AgentUse, AgentView, CollectionView, LineView, NodeAgent, NodeNeed, NodeProduce, NodeView, RefusedFile, ViewProblem } from "./view.js";

export type { ModelRow } from "./model-row.js";
export { modelRowOf } from "./model-row.js";
export { isBlobHash } from "./test-run/blob-hash.js";

/** Sent in the first frame of a socket, so a client built for another protocol can say so. */
export const PROTOCOL_VERSION = 1;

const requestId = z.string().min(1).describe("Chosen by the client; the answer carries it.");

const permissionSchema = z.enum(["acceptEdits", "bypass"]);
export type Permission = z.infer<typeof permissionSchema>;

const effortSchema = z.enum(["low", "medium", "high"]);
export type Effort = z.infer<typeof effortSchema>;

export const collectionReadRequest = z.strictObject({ id: requestId, type: z.literal("collection.read") });

export const agentWriteRequest = z.strictObject({ id: requestId, type: z.literal("agent.write"), line: z.string(), agent: z.string(), prompt: z.string(), settings: z.record(z.string(), z.unknown()).optional(), version: z.string() });

export const extraWriteRequest = z.strictObject({ id: requestId, type: z.literal("extra.write"), line: z.string(), agent: z.string(), text: z.string(), version: z.string() });

export const fixtureWriteRequest = z.strictObject({ id: requestId, type: z.literal("fixture.write"), line: z.string(), node: z.string(), needs: z.record(z.string(), z.string()) });

export const fixtureReadRequest = z.strictObject({ id: requestId, type: z.literal("fixture.read"), line: z.string(), node: z.string() });

export const runPreviewRequest = z.strictObject({ id: requestId, type: z.literal("run.preview"), line: z.string(), node: z.string(), fixture: z.record(z.string(), z.string()), folder: z.string(), permission: permissionSchema, model: z.string().optional(), effort: effortSchema.optional() });

export const runStartRequest = z.strictObject({ id: requestId, type: z.literal("run.start"), line: z.string(), node: z.string(), fixture: z.record(z.string(), z.string()), folder: z.string(), permission: permissionSchema, model: z.string().optional(), effort: effortSchema.optional() });

export const runCancelRequest = z.strictObject({ id: requestId, type: z.literal("run.cancel"), run: z.string() });

export const runReadRequest = z.strictObject({ id: requestId, type: z.literal("run.read"), run: z.string(), after: z.number().int().min(0) });

export const testStartRequest = z.strictObject({ id: requestId, type: z.literal("test.start"), line: z.string(), workspace: z.string(), entered: z.record(z.string(), z.string()), permission: permissionSchema, gitAndGh: z.boolean().optional() });

const standInAnswerShape = { outcome: z.string(), produced: z.record(z.string(), z.string()), files: z.record(z.string(), z.union([z.strictObject({ picked: z.string() }), z.strictObject({ pasted: z.string() })])).optional() };

export const testReplayRequest = z.strictObject({ id: requestId, type: z.literal("test.replay"), run: z.string(), visit: z.string(), permission: permissionSchema, answer: z.strictObject(standInAnswerShape).optional(), needs: z.record(z.string(), z.string()).optional() });
export const testReportRequest = z.strictObject({ id: requestId, type: z.literal("test.report"), run: z.string(), visit: z.string(), ...standInAnswerShape });

export const testCancelRequest = z.strictObject({ id: requestId, type: z.literal("test.cancel"), run: z.string() });

export const testVisitRequest = z.strictObject({ id: requestId, type: z.literal("test.visit"), run: z.string(), visit: z.string() });
export const testReadRequest = z.strictObject({ id: requestId, type: z.literal("test.read"), run: z.string() });

export const testPreviewRequest = z.strictObject({ id: requestId, type: z.literal("test.preview"), line: z.string(), entered: z.record(z.string(), z.string()) });

export const testLastRequest = z.strictObject({ id: requestId, type: z.literal("test.last"), line: z.string() });

export const testListRequest = z.strictObject({ id: requestId, type: z.literal("test.list") });

export const testAnswersRequest = z.strictObject({ id: requestId, type: z.literal("test.answers"), line: z.string(), node: z.string() });

export const mockHarnessRequest = z.strictObject({ id: requestId, type: z.literal("mock.harness") });
export const testMockRequest = z.strictObject({ id: requestId, type: z.literal("test.mock"), run: z.string(), visit: z.string(), outcome: z.string() });

export const modelsListRequest = z.strictObject({ id: requestId, type: z.literal("models.list"), runs_on: z.union([z.literal("local"), z.strictObject({ floor: z.string().min(1), cluster: z.string().min(1) })]).optional() });
export const clustersListRequest = z.strictObject({ id: requestId, type: z.literal("clusters.list") });
export const experimentListRequest = z.strictObject({ id: requestId, type: z.literal("experiment.list") });

export const experimentCreateRequest = z.strictObject({ id: requestId, type: z.literal("experiment.create"), experiment_id: z.string(), experiment: z.record(z.string(), z.unknown()) });
export const experimentSaveRequest = z.strictObject({ id: requestId, type: z.literal("experiment.save"), experiment_id: z.string(), experiment: z.record(z.string(), z.unknown()) });

export const experimentReadRequest = z.strictObject({ id: requestId, type: z.literal("experiment.read"), experiment_id: z.string() });
export const experimentPlanRequest = z.strictObject({ id: requestId, type: z.literal("experiment.plan"), experiment_id: z.string() });

const cellPermission = z.enum(["acceptEdits", "bypass"]);
export const experimentRunCellRequest = z.strictObject({ id: requestId, type: z.literal("experiment.run_cell"), experiment_id: z.string(), task: z.string(), arm: z.string(), replicate: z.number().int(), permission: cellPermission });
export const experimentStartRequest = z.strictObject({ id: requestId, type: z.literal("experiment.start"), experiment_id: z.string(), permission: cellPermission, rerun_errors: z.boolean().optional() });
export const experimentCancelRequest = z.strictObject({ id: requestId, type: z.literal("experiment.cancel"), experiment_id: z.string() });
export const experimentProgressRequest = z.strictObject({ id: requestId, type: z.literal("experiment.progress"), experiment_id: z.string() });
export const experimentResultsRequest = z.strictObject({ id: requestId, type: z.literal("experiment.results"), experiment_id: z.string(), version: z.string().optional() });
export const experimentCheckTasksRequest = z.strictObject({ id: requestId, type: z.literal("experiment.check_tasks"), experiment_id: z.string() });
export const experimentDiffRequest = z.strictObject({ id: requestId, type: z.literal("experiment.diff"), experiment_id: z.string(), task: z.string(), arm: z.string(), replicate: z.number().int() });
export const experimentProducedRequest = z.strictObject({ id: requestId, type: z.literal("experiment.produced"), experiment_id: z.string(), task: z.string(), arm: z.string(), replicate: z.number().int() });
export const experimentJudgeCellRequest = z.strictObject({ id: requestId, type: z.literal("experiment.judge_cell"), experiment_id: z.string(), task: z.string(), arm: z.string(), replicate: z.number().int() });
export const experimentTranscriptRequest = z.strictObject({ id: requestId, type: z.literal("experiment.transcript"), experiment_id: z.string(), task: z.string(), arm: z.string(), replicate: z.number().int() });

export const experimentValidateRequest = z.strictObject({ id: requestId, type: z.literal("experiment.validate"), experiment: z.record(z.string(), z.unknown()) });

// eslint-disable-next-line @typescript-eslint/naming-convention -- the wire spells these keys in snake_case
export type ExperimentListing = { id: string; line?: string; station?: string; state?: "current" | "older"; latest_at?: string; best_arm?: string };

export const githubStatusRequest = z.strictObject({ id: requestId, type: z.literal("github.status") });

export type GithubStatus = { state: "logged-in"; account: string; host: string } | { state: "logged-out" } | { state: "missing" };

export const floorConnectionRequest = z.strictObject({ id: requestId, type: z.literal("floor.connection") });
export const floorWorkersRequest = z.strictObject({ id: requestId, type: z.literal("floor.workers") });
export const floorPostRequest = z.strictObject({ id: requestId, type: z.literal("floor.post"), text: z.string() });
const blobSource = z.union([z.strictObject({ text: z.string() }), z.strictObject({ path: z.string() })], { error: "give exactly one of text or path" });

export const floorBlobRequest = z.strictObject({ id: requestId, type: z.literal("floor.blob"), source: blobSource });

export const folderOpenRequest = z.strictObject({ id: requestId, type: z.literal("folder.open"), path: z.string() });

export const fileOpenRequest = z.strictObject({ id: requestId, type: z.literal("file.open"), path: z.string() });

export const folderListRequest =z.strictObject({ id: requestId, type: z.literal("folder.list"), path: z.string().optional() });

export const testEventRequest = z.strictObject({ id: requestId, type: z.literal("test.event"), run: z.string(), event: z.string(), payload: z.record(z.string(), z.unknown()) });

/** A new request type is one schema here and one handler in the backend's table. */
export const requestSchema = z.discriminatedUnion("type", [collectionReadRequest, agentWriteRequest, extraWriteRequest, fixtureWriteRequest, fixtureReadRequest, runPreviewRequest, runStartRequest, runCancelRequest, runReadRequest, testStartRequest, testReplayRequest, testReportRequest, testCancelRequest, testReadRequest, testVisitRequest, testPreviewRequest, folderOpenRequest, fileOpenRequest,folderListRequest, testEventRequest, testLastRequest, testListRequest, testAnswersRequest, mockHarnessRequest, testMockRequest, githubStatusRequest, floorConnectionRequest, floorWorkersRequest, floorPostRequest, floorBlobRequest, experimentListRequest, experimentCreateRequest, experimentSaveRequest, experimentReadRequest, experimentValidateRequest, experimentPlanRequest, experimentRunCellRequest, experimentStartRequest, experimentCancelRequest, experimentProgressRequest, experimentResultsRequest, experimentCheckTasksRequest, experimentTranscriptRequest, experimentDiffRequest, experimentProducedRequest, experimentJudgeCellRequest, modelsListRequest, clustersListRequest]);

export type Request = z.infer<typeof requestSchema>;
export type RequestKind = Request["type"];

export const REQUEST_TYPES: RequestKind[] = requestSchema.options.map(({ shape }) => shape.type.value);

export interface ClusterListing {
  // eslint-disable-next-line @typescript-eslint/naming-convention -- the wire spells this key in snake_case
  floors: { name: string; problem?: string; clusters: { id: string; live: boolean; last_seen_at: string }[] }[];
  problem?: string;
}

export interface ModelsListing {
  clis: { name: "claude" | "codex" | "gemini"; found: boolean }[];
  models: ModelRow[];
}

/** What a request is answered with, in a `result` frame. */
export interface GivenNeed {
  name: string;
  kind: ItemKind;
  ref: string;
  text?: string;
  size?: number;
  cut?: true;
  binary?: true;
  missing?: true;
  unreadable?: string;
}

export type VisitDetail = { visit: string; given: GivenNeed[]; answerActions: ReportAction[]; next?: string; prompt?: string; promptCut?: true; transcript?: RunLine[]; transcriptCut?: true; lastTurnSeq?: number; produced?: ProducedFile[] };

/** A file a station declares in `produces`, as one finished experiment cell left it in its run folder: `text` for a text file up to 200 KB, else its `size` only. */
export type CellProducedFile = { path: string; found: boolean; size?: number; text?: string };
export type ProducedFile = { name: string; found: boolean; ref: string; text?: string; size?: number; cut?: true; binary?: true; unreadable?: string; path?: string };

export type ResultOf<Asked extends Request> = Asked extends { type: "collection.read" } ? CollectionView : Asked extends { type: "agent.write" | "extra.write" } ? { written: string } : Asked extends { type: "fixture.write" } ? { written: string } : Asked extends { type: "fixture.read" } ? { needs: Record<string, string> } : Asked extends { type: "run.preview" } ? RunPreview : Asked extends { type: "run.start" } ? { run: string } : Asked extends { type: "run.cancel" } ? { cancelled: string } : Asked extends { type: "run.read" } ? { lines: RunLine[]; ended?: RunEnding } : Asked extends { type: "test.start" } ? { run: string; folder: string } : Asked extends { type: "test.replay" } ? { run: string; folder: string } : Asked extends { type: "test.report" } ? { reported: string } : Asked extends { type: "test.cancel" } ? { cancelled: string } : Asked extends { type: "test.read" } ? TestRunState : Asked extends { type: "test.visit" } ? VisitDetail : Asked extends { type: "test.preview" } ? TestPreview & { whoAnswers: WhoAnswersRow[] } : Asked extends { type: "folder.open" | "file.open" } ? { opened: string } : Asked extends { type: "folder.list" } ? FolderListing : Asked extends { type: "test.event" } ? { answered: string[] } : Asked extends { type: "test.last" } ? { workspace: string; entered: Record<string, string> } | null : Asked extends { type: "test.list" } ? TestRunListing[] : Asked extends { type: "test.answers" } ? EarlierAnswer[] : Asked extends { type: "mock.harness" } ? { harness: "claude" | "codex" | null } : Asked extends { type: "test.mock" } ? { outcome: string; produced: Record<string, string>; files: Record<string, string> } : Asked extends { type: "github.status" } ? GithubStatus : Asked extends { type: "floor.connection" } ? { url: string; token: string; envPath: string } : Asked extends { type: "floor.post" } ? { status: number; body: string } : Asked extends { type: "floor.blob" } ? { hash: string } : Asked extends { type: "floor.workers" } ? WorkerClaimView[] : Asked extends { type: "experiment.list" } ? ExperimentListing[] : Asked extends { type: "experiment.create" } ? { created: string } : Asked extends { type: "experiment.save" } ? { saved: string } : Asked extends { type: "experiment.read" } ? { experiment: Record<string, unknown> } : Asked extends { type: "experiment.validate" } ? { problems: string[] } : Asked extends { type: "experiment.plan" } ? Plan : Asked extends { type: "experiment.run_cell" } ? { run: string } : Asked extends { type: "experiment.start" } ? { started: string; cells: number } : Asked extends { type: "experiment.cancel" } ? { cancelled: string } : Asked extends { type: "experiment.progress" } ? Progress : Asked extends { type: "experiment.results" } ? ExperimentResults : Asked extends { type: "experiment.check_tasks" } ? { task: string; red: boolean; tail: string }[] : Asked extends { type: "experiment.transcript" } ? { lines: RunLine[] } : Asked extends { type: "experiment.diff" } ? { patch: string } : Asked extends { type: "experiment.produced" } ? { files: CellProducedFile[] } : Asked extends { type: "experiment.judge_cell" } ? { judged: string } : Asked extends { type: "models.list" } ? ModelsListing : Asked extends { type: "clusters.list" } ? ClusterListing : never;

// Strict down to a node's agent; events, placeholders, needs, produces, edges, args, start and kind come from other packages and are only checked to be objects where required.
const presentObject = <Shape>() => z.custom<Shape>((value) => typeof value === "object" && value !== null);

const nodeAgentSchema = z.looseObject({ name: z.string(), file: z.string(), version: z.string().nullable(), prompt: z.string().nullable(), settings: z.record(z.string(), z.unknown()) });

const nodeViewSchema = z.looseObject({
  id: z.string(),
  station: z.string().optional(),
  fanout: z.looseObject({ over: z.string(), to: z.string() }).optional(),
  kind: z.custom<StationKind>().optional(),
  description: z.string().optional(),
  outcomes: z.array(z.string()),
  needs: z.array(presentObject<NodeNeed>()),
  produces: z.array(presentObject<NodeProduce>()),
  agentDefinition: z.string().optional(),
  resultRequired: z.boolean().optional(),
  events: presentObject<NodeEvents>(),
  agent: nodeAgentSchema.optional(),
  placeholders: z.custom<PromptPlaceholders>().optional(),
  extra: z.looseObject({ file: z.string(), text: z.string(), version: z.string() }).optional(),
});

const viewProblemSchema = z.looseObject({ rule: z.string(), node: z.string().optional(), message: z.string() });

const lineViewSchema = z.looseObject({
  id: z.string(),
  file: z.string(),
  entry: z.string(),
  exit: z.string(),
  fail: z.string().optional(),
  start: z.custom<LineStart>().optional(),
  args: z.record(z.string(), z.custom<LineArgSpec>()),
  nodes: z.array(nodeViewSchema),
  edges: z.array(z.custom<LineEdge>()),
  problems: z.array(viewProblemSchema),
});

const agentViewSchema = z.looseObject({
  name: z.string(),
  file: z.string(),
  extraFile: z.string().optional(),
  source: z.enum(["collection-new", "replaced", "extended"]),
  settings: z.record(z.string(), z.unknown()),
  prompt: z.string().nullable(),
  usedBy: z.array(z.looseObject({ line: z.string(), node: z.string() })),
});

export const collectionViewSchema: z.ZodType<CollectionView> = z.looseObject({
  folder: z.string().optional(),
  skills: z.array(z.string()).optional(),
  environment: z.array(z.looseObject({ name: z.string(), files: z.array(z.string()) })).optional(),
  lines: z.array(lineViewSchema),
  agents: z.array(agentViewSchema),
  refused: z.array(z.looseObject({ path: z.string(), reason: z.string() })),
  counts: z.looseObject({ lines: z.number(), agents: z.number(), refused: z.number(), problems: z.number() }),
});

/** What the acceptance tests of `reference_sha` said of a cell: red at the start, green on the agent's tree. */
export const acceptanceSchema = z.strictObject({ red_on_base: z.boolean(), green_after: z.boolean(), passed: z.boolean(), tail: z.string(), timed_out: z.boolean() });

/** What the subject's own checks said of a cell, as `checks.json` holds it. */
export const checksScoreSchema = z.strictObject({
  setup: z.strictObject({ passed: z.boolean(), tail: z.string(), wall_ms: z.number() }).optional(),
  checks: z.array(z.strictObject({ name: z.string(), passed: z.boolean(), timed_out: z.boolean(), exit_code: z.number().nullable(), tail: z.string(), wall_ms: z.number() })),
});

export type ChecksScore = z.infer<typeof checksScoreSchema>;

const MAX_GRADE = 5;
const gradeSchema = z.number().int().min(1).max(MAX_GRADE);

/** What the judge said of a cell, as `judge.json` holds it: grades, or why it could not grade. */
export const judgeSchema = z.union([
  z.strictObject({ model: z.string(), correctness: gradeSchema, completeness: gradeSchema, closeness: gradeSchema.optional(), rationale: z.string(), cost_usd: z.number().optional() }),
  z.strictObject({ model: z.string(), error: z.string(), cost_usd: z.number().optional() }),
]);

export const cellResultSchema = z.strictObject({
  task: z.string(),
  arm: z.string(),
  replicate: z.number().int(),
  permission: cellPermission,
  state: z.enum(["done", "error"]),
  reason: z.string().optional(),
  fingerprint: z.strictObject({ station_version: z.string(), prompt_sha256: z.string(), model: z.string(), effort: z.string().optional(), cli_version: z.string(), start_sha: z.string() }),
  outcome: z.string().optional(),
  produced: z.array(z.strictObject({ name: z.string(), found: z.boolean() })),
  exit_code: z.number().nullable(),
  cost_usd: z.number().optional(),
  /** `prices` when the cost was worked out from the agent file's prices, because the CLI stated none. */
  cost_source: z.literal("prices").optional(),
  turns: z.number().optional(),
  reference: z.strictObject({ files: z.array(z.string()), additions: z.number(), deletions: z.number(), reference_files: z.array(z.string()), jaccard_files: z.number() }).optional(),
  outcome_matches: z.boolean().optional(),
  score_error: z.string().optional(),
  cleanup_error: z.string().optional(),
  tokens: z.strictObject({ input: z.number(), output: z.number() }).optional(),
  wall_ms: z.number(),
  started_at: z.string(),
  /** Where a cluster cell ran: the floor, its cluster, the floor run and the visit. */
  runs_on: z.strictObject({ floor: z.string(), cluster: z.string(), run: z.string(), visit: z.string() }).optional(),
  acceptance: acceptanceSchema.optional(),
  checks: checksScoreSchema.optional(),
  /** Why the acceptance tests could not run; sent to the page, never stored. */
  acceptance_error: z.string().optional(),
  /** What the judge said; sent to the page, never in `cell.json`. */
  judge: judgeSchema.optional(),
});

/** What one cell of an experiment came to, as `cell.json` holds it. */
export type CellResult = z.infer<typeof cellResultSchema>;

const spreadSchema = z.strictObject({ p25: z.number(), median: z.number(), p75: z.number() });

export const armSummarySchema = z.strictObject({
  arm: z.string(),
  cells: z.number(),
  errors: z.number(),
  working: z.number(),
  success_rate: z.number(),
  judge_mean: z.number().nullable(),
  quality: z.number(),
  cost_usd: spreadSchema.nullable(),
  wall_ms: spreadSchema,
  cost_per_working_usd: z.number().nullable(),
  few: z.boolean(),
  score: z.number(),
  rank: z.number(),
});

/** How the arms of one station version rank by the experiment's weights. */
export const summarySchema = z.strictObject({
  version: z.string(),
  weights: z.strictObject({ quality: z.number(), cost: z.number(), time: z.number() }),
  arms: z.array(armSummarySchema),
  judge_cost_usd: z.number(),
});

export type ArmSummary = z.infer<typeof armSummarySchema>;
export type Summary = z.infer<typeof summarySchema>;

/** The cells of one version of an experiment's station, and the versions that have cells. */
export type ExperimentResults = z.infer<typeof experimentResultsSchema>;
export const experimentResultsSchema = z.strictObject({ current: z.string(), shown: z.string(), versions: z.array(z.strictObject({ version: z.string(), cells: z.number(), latest_at: z.string() })), cells: z.array(cellResultSchema), judge_cost_usd: z.number(), summary: summarySchema });

/** How far an experiment's run has got: one entry for each cell of the plan. */
export type Progress = z.infer<typeof progressSchema>;
export const progressSchema = z.strictObject({
  experiment_id: z.string(),
  state: z.enum(["idle", "running", "cancelled", "budget_reached", "finished"]),
  version: z.string(),
  cells: z.array(z.strictObject({ task: z.string(), arm: z.string(), replicate: z.number().int(), state: z.enum(["waiting", "running", "done", "error"]), outcome: z.string().optional(), reason: z.string().optional(), run: z.string().optional() })),
  spent_usd: z.number(),
  uncosted: z.number().int(),
});

export const helloFrame = z.strictObject({ type: z.literal("hello"), version: z.number().int() });
export const resultFrame = z.strictObject({ id: requestId, type: z.literal("result"), result: z.unknown() });
export const refusedFrame = z.strictObject({ id: requestId.optional(), type: z.literal("refused"), reason: z.string() });
export const collectionFrame = z.strictObject({ type: z.literal("collection"), collection: collectionViewSchema });

export const runOutputFrame = z.strictObject({ type: z.literal("run.output"), run: z.string(), line: z.strictObject({ stream: z.enum(["stdout", "stderr"]), text: z.string() }) });
export const runEndedFrame = z.strictObject({ type: z.literal("run.ended"), run: z.string(),
  exitCode: z.number().nullable(),
  error: z.string().optional(),
  outcome: z.string().optional(),
  costUsd: z.number().optional(),
  durationMs: z.number().optional(),
  producedValues: z.record(z.string(), z.string()).optional(),
  produced: z.array(z.strictObject({ name: z.string(), found: z.boolean() })).optional(),
  edge: z.strictObject({ from: z.string(), to: z.string(), on: z.string(), iterationMax: z.number().optional(), unattendedMax: z.number().optional() }).optional(),
});

const testRunStateSchema: z.ZodType<TestRunState> = z.strictObject({
  folder: z.string(),
  lineId: z.string(),
  status: z.enum(["running", "waiting", "settled"]),
  ending: z.strictObject({ outcome: z.enum(["finished", "iteration_max", "error", "failed", "cancelled"]), reason: z.string().optional() }).optional(),
  replayOf: z.strictObject({ run: z.string(), visit: z.string(), label: z.string().optional() }).optional(),
  permission: permissionSchema.optional(),
  problem: z.string().optional(),
  visits: z.array(presentObject<VisitState>()),
  actions: z.record(z.string(), z.array(presentObject<StandInAction>())),
  bag: z.optional(z.array(z.strictObject({ name: z.string(), kind: z.enum(["value", "file", "git"]), ref: z.string(), by: z.string(), size: z.number().optional() }))),
});

export const testChangedFrame = z.strictObject({ type: z.literal("test.changed"), run: z.string(), state: testRunStateSchema });

export const testTurnFrame = z.strictObject({ type: z.literal("test.turn"), run: z.string(), visit: z.string(), seq: z.number().int(), line: z.string() });

export const experimentCellFrame = z.strictObject({ type: z.literal("experiment.cell"), experiment_id: z.string(), cell: cellResultSchema });

export const experimentProgressFrame = z.strictObject({ type: z.literal("experiment.progress"), progress: progressSchema });

export const serverFrameSchema = z.discriminatedUnion("type", [helloFrame, resultFrame, refusedFrame, collectionFrame, runOutputFrame, runEndedFrame, testChangedFrame, testTurnFrame, experimentCellFrame, experimentProgressFrame]);

export type ServerFrame = z.infer<typeof serverFrameSchema>;
