// A request in, one frame out. Adding a request type is its schema in the protocol and its handler in `HANDLERS`.
import { REQUEST_TYPES, requestSchema, type Request, type RequestKind, type ResultOf, type ServerFrame } from "../protocol.js";
import { enforce } from "@re-cinq/floor-assembly-lines";
import { z } from "zod";
import type { CollectionView } from "../view.js";
import type { AgentEdit } from "./agent-file-text.js";
import { fixtureRead, fixtureWrite, type FixtureRead, type FixtureWrite } from "./fixture-requests.js";
import { runPreviewHandler, type RunPreviewRequest } from "./run-preview-request.js";
import { runCancelHandler, type RunCancelRequest } from "./run-cancel-request.js";
import { runStartHandler, type RunStartRequest } from "./run-start-request.js";
import { runReadHandler, type RunReadRequest } from "./run-read-request.js";
import { experimentListHandler, type ExperimentListRequest } from "./experiment-list-request.js";
import { experimentReadHandler, type ExperimentReadRequest } from "./experiment-read-request.js";
import { experimentPlanHandler, type ExperimentPlanRequest } from "./experiment-plan-request.js";
import { experimentValidateHandler, type ExperimentValidateRequest } from "./experiment-validate-request.js";
import { experimentCreateHandler, type ExperimentCreateRequest } from "./experiment-create-request.js";
import { experimentCancelHandler, experimentProgressHandler, experimentStartHandler, type ExperimentCancelRequest, type ExperimentProgressRequest, type ExperimentStartRequest } from "./experiment-run-request.js";
import { experimentRunCellHandler, type ExperimentRunCellRequest } from "./experiment-run-cell-request.js";
import { experimentCheckTasksHandler, type ExperimentCheckTasksRequest } from "./experiment-check-tasks-request.js";
import { experimentResultsHandler, type ExperimentResultsRequest } from "./experiment-results-request.js";
import { experimentJudgeCellHandler, type ExperimentJudgeCellRequest } from "./experiment-judge-request.js";
import { experimentDiffHandler, type ExperimentDiffRequest } from "./experiment-diff-request.js";
import { experimentProducedHandler, type ExperimentProducedRequest } from "./experiment-produced-request.js";
import { experimentTranscriptHandler, type ExperimentTranscriptRequest } from "./experiment-transcript-request.js";
import { experimentSaveHandler, type ExperimentSaveRequest } from "./experiment-save-request.js";
import { clustersListHandler, type ClustersListRequest } from "./clusters-list-request.js";
import { modelsListHandler, type ModelsListRequest } from "./models-list-request.js";
import { testListHandler, type TestListRequest } from "./test-list-requests.js";
import { testAnswersHandler, type TestAnswersRequest } from "./test-answers-request.js";
import { mockHarnessHandler, testMockHandler, type MockHarnessRequest, type TestMockRequest } from "./mock-requests.js";
import { githubStatusHandler, type GithubStatusRequest } from "./github-status-request.js";
import { floorConnectionHandler, type FloorConnectionRequest } from "./floor-connection-request.js";
import { floorWorkersHandler, type FloorWorkersRequest } from "./floor-workers-request.js";
import { floorPostHandler, type FloorPostRequest } from "./floor-post-request.js";
import { floorBlobHandler, type FloorBlobRequest } from "./floor-blob-request.js";
import { testLastHandler, type TestLastRequest } from "./test-last-requests.js";
import { folderListHandler, testEventHandler, folderOpenHandler, fileOpenHandler, type FileOpenRequest, testCancelHandler, testPreviewHandler, testReadHandler, testVisitHandler, testReportHandler, testStartHandler, testReplayHandler, type FolderListRequest, type TestEventRequest, type FolderOpenRequest, type TestCancelRequest, type TestPreviewRequest, type TestReadRequest, type TestVisitRequest, type TestReportRequest, type TestStartRequest, type TestReplayRequest } from "./test-run-requests.js";
import type { RunPicks } from "./embedded-agents.js";
import type { TestRunState } from "../test-run/test-run-state.js";
import type { RunRecord, RunTranscript } from "../run/run-records.js";

export interface FollowedFloorRun {
  /** The latest state the watch of the floor's run heard; a running state without visits before the first. */
  state: TestRunState;
  /** The floor connection the run was started on. */
  floor: { url: string; token: string };
  stop(): void;
  /** When the floor created the run, an ISO time. */
  startedAt: string;
}

export interface StudioContext {
  /** The frontmatter keys the host owns, accepted in an agent file. */
  hostKeys: readonly string[];
  /** What the embedded agents pick up for each floor run, by the floor's run id. */
  picks: Map<string, RunPicks>;
  /** Each floor run the studio watches, by the floor's run id. */
  floorRuns: Map<string, FollowedFloorRun>;
  readCollection(): Promise<CollectionView>;
  /** Rewrites the agent file at a collection-relative path, refused when it changed since it was read. */
  writeAgent(file: string, edit: AgentEdit): Promise<void>;
  /** Rewrites an `.extra.md` file at a collection-relative path, refused when it changed since it was read. */
  writeExtra(file: string, edit: { text: string; version: string }): Promise<void>;
  /** The saved needs of a node's fixture; empty when none was saved. */
  readFixture(line: string, node: string): Promise<Record<string, string>>;
  writeFixture(line: string, node: string, needs: Record<string, string>): Promise<void>;
  readRun(run: string): Promise<RunTranscript | undefined>;
  writeRun(run: string, transcript: RunTranscript): Promise<void>;
  /** The record of each run started by `run.start`, by run id; kept after the run ends. */
  runs: Map<string, RunRecord>;
  /** The folder the studio serves: a test run snapshots it. */
  collectionDir: string;
  /** Environment laid over the studio's own for each started process. */
  runEnv?: Record<string, string>;
  /** Aborted when the studio closes, for the commands it must not leave running. */
  stopping?: AbortSignal;
  /** How long a `codex debug models` and a listed floor get to answer; left out, 10 s and 5 s. */
  waits?: { codexListMs?: number; floorAnswerMs?: number };
  /** Where the embedded floor is serving; absent while it is not. */
  floorConnection?: { url: string; token: string; timeoutMs?: number };
  /** The name of the launcher that runs an agent station's model. */
  launcherNameFor: (model: string | undefined) => string;
  /** Reports a problem that does not refuse a request; the embedded floor's is standard error. */
  warn: (message: string) => void;
  /** Sends a frame to every open socket. */
  broadcast(frame: ServerFrame): void;
  /** Opens a folder in the desktop's file manager. */
  openFolder(path: string): void;
}

export interface Handler<Asked extends Request> {
  type: Asked["type"];
  handle(context: StudioContext, request: Asked): Promise<ResultOf<Asked>>;
}

function agentFileOf({ lines }: CollectionView, lineId: string, agentName: string): string | undefined {
  const nodes = lines.find(({ id }) => id === lineId)?.nodes ?? [];

  const agents = nodes.map((node) => node.agent);

  return agents.find((each) => each?.name === agentName)?.file;
}

type AgentWrite = Extract<Request, { type: "agent.write" }>;

const agentWrite: Handler<AgentWrite> = {
  type: "agent.write",
  handle: async (context, { line, agent, prompt, settings, version }) => {
    const file = agentFileOf(await context.readCollection(), line, agent);

    enforce(file, `line ${line} has no agent ${agent}`);
    await context.writeAgent(file, { prompt, settings, version });

    return { written: file };
  },
};

function extraFileOf({ lines }: CollectionView, lineId: string, agentName: string): string | undefined {
  const nodes = lines.find(({ id }) => id === lineId)?.nodes ?? [];

  const node = nodes.find((each) => each.agentDefinition === agentName && each.extra);

  return node?.extra?.file;
}

type ExtraWrite = Extract<Request, { type: "extra.write" }>;

const extraWrite: Handler<ExtraWrite> = {
  type: "extra.write",
  handle: async (context, { line, agent, text, version }) => {
    const file = extraFileOf(await context.readCollection(), line, agent);

    enforce(file, `line ${line} has no extra file for agent ${agent}`);
    await context.writeExtra(file, { text, version });

    return { written: file };
  },
};

type CollectionRead = Extract<Request, { type: "collection.read" }>;

const collectionRead: Handler<CollectionRead> = { type: "collection.read", handle: (context) => context.readCollection() };

/** One handler for each request type: a test holds the list to `REQUEST_TYPES`. */
export const HANDLERS: (Handler<CollectionRead> | Handler<AgentWrite> | Handler<ExtraWrite> | Handler<FixtureWrite> | Handler<FixtureRead> | Handler<RunPreviewRequest> | Handler<RunStartRequest> | Handler<RunCancelRequest> | Handler<RunReadRequest> | Handler<TestStartRequest> | Handler<TestReplayRequest> | Handler<TestReportRequest> | Handler<TestCancelRequest> | Handler<TestReadRequest> | Handler<TestVisitRequest> | Handler<TestPreviewRequest> | Handler<FolderOpenRequest> | Handler<FileOpenRequest> |Handler<FolderListRequest> | Handler<TestEventRequest> | Handler<TestLastRequest> | Handler<TestListRequest> | Handler<TestAnswersRequest> | Handler<MockHarnessRequest> | Handler<TestMockRequest> | Handler<GithubStatusRequest> | Handler<FloorConnectionRequest> | Handler<FloorWorkersRequest> | Handler<FloorPostRequest> | Handler<FloorBlobRequest> | Handler<ExperimentListRequest> | Handler<ExperimentCreateRequest> | Handler<ExperimentSaveRequest> | Handler<ExperimentReadRequest> | Handler<ExperimentValidateRequest> | Handler<ExperimentPlanRequest> | Handler<ExperimentRunCellRequest> | Handler<ExperimentStartRequest> | Handler<ExperimentCancelRequest> | Handler<ExperimentProgressRequest> | Handler<ExperimentResultsRequest> | Handler<ExperimentCheckTasksRequest> | Handler<ExperimentTranscriptRequest> | Handler<ExperimentDiffRequest> | Handler<ExperimentProducedRequest> | Handler<ExperimentJudgeCellRequest> | Handler<ModelsListRequest> | Handler<ClustersListRequest>)[] = [collectionRead, agentWrite, extraWrite, fixtureWrite, fixtureRead, runPreviewHandler, runStartHandler, runCancelHandler, runReadHandler, testStartHandler, testReplayHandler, testReportHandler, testCancelHandler, testReadHandler, testVisitHandler, testPreviewHandler, folderOpenHandler, fileOpenHandler, folderListHandler, testEventHandler, testLastHandler, testListHandler, testAnswersHandler, mockHarnessHandler, testMockHandler, githubStatusHandler, floorConnectionHandler, floorWorkersHandler, floorPostHandler, floorBlobHandler, experimentListHandler, experimentCreateHandler, experimentSaveHandler, experimentReadHandler, experimentValidateHandler, experimentPlanHandler, experimentRunCellHandler, experimentStartHandler, experimentCancelHandler, experimentProgressHandler, experimentResultsHandler, experimentCheckTasksHandler, experimentTranscriptHandler, experimentDiffHandler, experimentProducedHandler, experimentJudgeCellHandler, modelsListHandler, clustersListHandler];

export async function answerFrame(text: string, context: StudioContext): Promise<ServerFrame> {
  const held = parsedJson(text);
  const id = idOf(held);
  const parsed = requestSchema.safeParse(held);

  if (!parsed.success) return { ...(id && { id }), type: "refused", reason: refusalOf(held, parsed.error) };

  return handled(parsed.data, context);
}

async function handled(request: Request, context: StudioContext): Promise<ServerFrame> {
  const handler = new Map(HANDLERS.map((each) => [each.type, each])).get(request.type);

  if (!handler) return { id: request.id, type: "refused", reason: `no handler for ${request.type}` };

  return (handler as Handler<Request>).handle(context, request).then(
    (result): ServerFrame => ({ id: request.id, type: "result", result }),
    (cause: unknown): ServerFrame => ({ id: request.id, type: "refused", reason: cause instanceof Error ? cause.message : String(cause) }),
  );
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return NOT_JSON;
  }
}

const NOT_JSON = Symbol("not json");

function idOf(held: unknown): string | undefined {
  const id = typeof held === "object" && held !== null && "id" in held ? held.id : undefined;

  return typeof id === "string" && id !== "" ? id : undefined;
}

function refusalOf(held: unknown, error: z.ZodError): string {
  if (held === NOT_JSON) return "the frame is not JSON";
  const type = typeof held === "object" && held !== null && "type" in held ? held.type : undefined;

  return REQUEST_TYPES.includes(type as RequestKind) ? z.prettifyError(error) : `unknown request type ${JSON.stringify(type)}; known: ${REQUEST_TYPES.join(", ")}`;
}
