// The page's one link to the backend: a WebSocket opened with the launch token, every frame checked against the protocol's schema, requests matched to their answers by id, and a reconnect with backoff that reads the collection again. Pushes are not replayed, so a connection that drops and returns reads the collection again and tells `onOpened` listeners, which read again whatever else they follow. A read that fails, whether the page asked or the backend re-read on its own and pushed an unasked `refused`, replaces the collection with its reason.
import { collectionViewSchema, PROTOCOL_VERSION, type CollectionView, type Request, type ServerFrame } from "@protocol";
import { ListenerSet } from "./listener-set";
import type { BlobSource, ClusterListings, EarlierAnswers, ExperimentCellFrame, ExperimentCellListener, ExperimentListings, ExperimentProgressFrame, ExperimentProgressListener, FieldsOf, FloorAnswer, FloorConnection, FolderListing, LastTest, MockHarness, MockedAnswer, ModelListings, PreviewFields, ResultFor, RunFrameListener, RunPreviewResult, RunReadResult, RunStartResult, StartFields, StoredBlob, TestChangedFrame, TestChangedListener, TestEventFields, TestPreviewFields, TestPreviewResult, TestReadResult, TestReplayFields, TestReplayResult, TestReportFields, TestRunListings, TestStartFields, TestStartResult, TestTurnFrame, TestTurnListener, VisitDetail, WorkerClaims } from "./request-types";
import { isRunFrame, readFrame, unreadableFrame, type RunFrame } from "./server-frames";

export type ConnectionState =
  | { status: "connecting" } | { status: "open" }
  | { status: "closed"; reason: string; retrying: boolean }
  | { status: "refused"; reason: string };

export interface StudioSnapshot {
  connection: ConnectionState;
  collection: CollectionView | null;
  /** Why the backend could not read the collection, when it said so. */
  readError: string | null;
}

export interface ConnectionOptions {
  /** The backend's `ws://` address, without the token. */
  socket: string;
  token: string;
  /** Milliseconds to wait before attempt number `attempt` (0 for the first retry). */
  retryDelay?: (attempt: number) => number;
}

const FIRST_RETRY_MS = 500;
const LONGEST_RETRY_MS = 10_000;
const PROBE_TIMEOUT_MS = 2000;
const UNREACHABLE = "cannot reach the studio";
const DROPPED = "the connection to the studio dropped";

/** What one socket has been through, so its end can be told apart from a refused handshake. */
interface Attempt {
  opened: boolean;
  ended: boolean;
}

export * from "./request-types";

const backoff = (attempt: number): number => Math.min(FIRST_RETRY_MS * 2 ** attempt, LONGEST_RETRY_MS);

interface Waiting {
  resolve: (result: unknown) => void;
  reject: (reason: Error) => void;
}

export class StudioConnection {
  private current: StudioSnapshot = { connection: { status: "connecting" }, collection: null, readError: null };
  private readonly listeners = new ListenerSet();
  private readonly waiting = new Map<string, Waiting>();
  private readonly runListeners = new ListenerSet<RunFrame>();
  private readonly progressListeners = new ListenerSet<ExperimentProgressFrame>();
  private readonly cellListeners = new ListenerSet<ExperimentCellFrame>();
  private readonly testListeners = new ListenerSet<TestChangedFrame>();
  private readonly turnListeners = new ListenerSet<TestTurnFrame>();
  private readonly openedListeners = new ListenerSet();
  private socket: WebSocket | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private attempt = 0;
  private requests = 0;
  private stopped = false;

  constructor(private readonly options: ConnectionOptions) {}

  /** The same object until something changes, so a React store can compare it. */
  snapshot(): StudioSnapshot {
    return this.current;
  }

  subscribe(listener: () => void): () => void {
    return this.listeners.subscribe(listener);
  }

  start(): void {
    this.stopped = false;
    this.open();
  }

  close(): void {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    this.socket?.close();
    this.change({ connection: { status: "closed", reason: "closed by the page", retrying: false } });
  }

  /** Sends a request and resolves with the `result` of the frame that carries its id; rejects with the reason of a `refused` one. */
  request(type: Request["type"], fields: Record<string, unknown> = {}): Promise<unknown> {
    return new Promise((resolve, reject) => {
      this.requests += 1;
      const id = `r${this.requests}`;

      this.waiting.set(id, { resolve, reject });
      this.socket?.send(JSON.stringify({ ...fields, id, type }));
    });
  }

  /** One request of the protocol: its fields and its result are the ones the protocol declares for `type`. */
  private ask<Type extends Request["type"]>(type: Type, fields?: FieldsOf<Type>): Promise<ResultFor<Type>> {
    return this.request(type, fields) as Promise<ResultFor<Type>>;
  }

  /** Asks the backend to write an agent's prompt, given the version of the file the page read. */
  writeAgent(fields: { line: string; agent: string; prompt: string; settings?: Record<string, unknown>; version: string }): Promise<unknown> {
    return this.request("agent.write", fields);
  }

  /** Asks the backend to write an agent's extra prompt file, given the version of the file the page read. */
  writeExtra(fields: { line: string; agent: string; text: string; version: string }): Promise<unknown> { return this.request("extra.write", fields); }

  /** Asks the backend what a run of one station would do, without starting it. */
  previewRun(fields: PreviewFields): Promise<RunPreviewResult> {
    return this.ask("run.preview", fields);
  }

  /** Asks the backend what a test run of a whole line would need, without starting it. */
  previewTest(fields: TestPreviewFields): Promise<TestPreviewResult> {
    return this.ask("test.preview", fields);
  }

  /** Asks the backend to start a test run of a whole line. */
  startTest(fields: TestStartFields): Promise<TestStartResult> {
    return this.ask("test.start", fields);
  }

  /** Asks the backend to start a new test run that replays an earlier one from a visit. */
  replayTest(fields: TestReplayFields): Promise<TestReplayResult> {
    return this.ask("test.replay", fields);
  }

  /** Asks which workspace and inputs a line was last tested with. */
  lastTest(line: string): Promise<LastTest | null> {
    return this.ask("test.last", { line });
  }

  /** Asks where the floor listens and the token that opens it. */
  floorConnection(): Promise<FloorConnection> { return this.ask("floor.connection"); }

  /** Asks which workers have claimed work from the floor, and when last. */
  floorWorkers(): Promise<WorkerClaims> { return this.ask("floor.workers"); }

  /** Sends event text to the floor as a worker would and returns its answer. */
  postToFloor(text: string): Promise<FloorAnswer> {
    return this.ask("floor.post", { text });
  }

  /** Stores pasted text or a file on the floor and answers the blob's hash. */
  storeBlob(source: BlobSource): Promise<StoredBlob> {
    return this.ask("floor.blob", { source });
  }

  /** Asks the backend for the answers earlier visits of one node reported in the runs of a line. */
  earlierAnswers(line: string, node: string): Promise<EarlierAnswers> {
    return this.ask("test.answers", { line, node });
  }

  /** Asks which agent CLI the machine has, if any. */
  mockHarness(): Promise<MockHarness> {
    return this.ask("mock.harness");
  }

  /** Asks whether gh is installed and logged in on this machine. */
  githubStatus(): Promise<ResultFor<"github.status">> { return this.ask("github.status"); }

  /** Asks the agent CLI to make up an answer of the right format for a waiting visit. */
  mockAnswer(run: string, visit: string, outcome: string): Promise<MockedAnswer> {
    return this.ask("test.mock", { run, visit, outcome });
  }

  /** Asks for every test run the studio knows, newest first. */
  listTests(): Promise<TestRunListings> { return this.ask("test.list"); }

  /** Asks for every experiment folder of the open pack, by id. */
  listExperiments(): Promise<ExperimentListings> { return this.ask("experiment.list"); }

  /** Asks for the `experiment.json` of one experiment folder. */
  readExperiment(experimentId: string) { return this.ask("experiment.read", { experiment_id: experimentId }); }

  /** Asks for the models this machine can run, with the CLIs found. */
  listModels(runsOn?: FieldsOf<"models.list">["runs_on"]): Promise<ModelListings> { return this.ask("models.list", runsOn === undefined ? undefined : { runs_on: runsOn }); }

  /** Asks every floor in floors.json for its clusters, and whether each is live. */
  listClusters(): Promise<ClusterListings> { return this.ask("clusters.list"); }

  /** Asks the backend to rewrite the `experiment.json` of one experiment folder. */
  saveExperiment(experimentId: string, experiment: Record<string, unknown>) { return this.ask("experiment.save", { experiment_id: experimentId, experiment }); }

  planExperiment(experimentId: string) { return this.ask("experiment.plan", { experiment_id: experimentId }); }
  /** Starts one cell of an experiment; answered with the run once the agent has started. */
  runExperimentCell({ experimentId, ...cell }: { experimentId: string; task: string; arm: string; replicate: number; permission: "acceptEdits" | "bypass" }) { return this.ask("experiment.run_cell", { experiment_id: experimentId, ...cell }); }
  /** Asks for the results of one version of an experiment's station, the current or newest when none is named, and the versions that have cells. */
  experimentResults(experimentId: string, version?: string) { return this.ask("experiment.results", { experiment_id: experimentId, ...(version ? { version } : {}) }); }
  /** Asks which tasks of an experiment have acceptance tests that are red at the start. */
  checkExperimentTasks(experimentId: string) { return this.ask("experiment.check_tasks", { experiment_id: experimentId }); }
  /** Asks for the lines the agent printed in one finished cell. */
  experimentTranscript(experimentId: string, cell: { task: string; arm: string; replicate: number }) { return this.ask("experiment.transcript", { experiment_id: experimentId, ...cell }); }
  /** Asks for the patch the agent left in one finished cell. */
  experimentProduced(experimentId: string, cell: { task: string; arm: string; replicate: number }) { return this.ask("experiment.produced", { experiment_id: experimentId, ...cell }); }
  experimentDiff(experimentId: string, cell: { task: string; arm: string; replicate: number }) { return this.ask("experiment.diff", { experiment_id: experimentId, ...cell }); }
  /** Starts the cells of an experiment that have no result yet; answered with the number still to run. */
  startExperiment(experimentId: string, permission: "acceptEdits" | "bypass") { return this.ask("experiment.start", { experiment_id: experimentId, permission }); }
  /** Runs again only the cells of an experiment that ended in error; answered with the number to run. */
  rerunExperimentErrors(experimentId: string, permission: "acceptEdits" | "bypass") { return this.ask("experiment.start", { experiment_id: experimentId, permission, rerun_errors: true }); }
  /** Stops the agents of a running experiment; answered once they have stopped. */
  cancelExperiment(experimentId: string) { return this.ask("experiment.cancel", { experiment_id: experimentId }); }
  /** Asks how far an experiment's run has got. */
  experimentProgress(experimentId: string) { return this.ask("experiment.progress", { experiment_id: experimentId }); }
  /** Hands every progress push to the listener until the returned function is called. */
  onExperimentProgress(listener: ExperimentProgressListener): () => void { return this.progressListeners.subscribe(listener); }
  /** Asks for a judge's grades of one finished cell again. */
  judgeExperimentCell(experimentId: string, cell: { task: string; arm: string; replicate: number }) { return this.ask("experiment.judge_cell", { experiment_id: experimentId, ...cell }); }
  /** Hands every experiment cell that finishes to the listener until the returned function is called. */
  onExperimentCell(listener: ExperimentCellListener): () => void { return this.cellListeners.subscribe(listener); }

  /** Asks what is wrong with an experiment as edited. */
  validateExperiment(experiment: Record<string, unknown>) { return this.ask("experiment.validate", { experiment }); }

  /** Reports a waiting visit of a test run on a person's behalf. */
  reportTest(fields: TestReportFields): Promise<unknown> {
    return this.request("test.report", fields);
  }

  /** Sends an event into a test run on a person's behalf. */
  sendTestEvent(fields: TestEventFields): Promise<unknown> {
    return this.request("test.event", fields);
  }

  /** Asks the backend which folders and files a folder holds. */
  listFolder(path?: string): Promise<FolderListing> {
    return this.ask("folder.list", path === undefined ? {} : { path });
  }

  /** Asks the backend to open a folder inside a test run's folder. */
  openFolder(path: string): Promise<unknown> {
    return this.request("folder.open", { path });
  }

  /** Asks the backend to open a file inside a test run's folder. */
  openFile(path: string): Promise<unknown> {
    return this.request("file.open", { path });
  }

  /** Asks the backend to start a run of one station. */
  startRun(fields: StartFields): Promise<RunStartResult> {
    return this.ask("run.start", fields);
  }

  /** Asks the backend for a run's transcript from a line on, and how it ended if it has. */
  readRun(fields: { run: string; after: number }): Promise<RunReadResult> {
    return this.ask("run.read", fields);
  }

  /** Asks the backend for the need values kept for a node's station. */
  readFixture(fields: { line: string; node: string }): Promise<{ needs: Record<string, string> }> {
    return this.ask("fixture.read", fields);
  }

  /** Asks the backend to keep the need values for a node's station. */
  writeFixture(fields: { line: string; node: string; needs: Record<string, string> }): Promise<unknown> {
    return this.request("fixture.write", fields);
  }

  /** Asks the backend to cancel a run it started. */
  cancelRun(run: string): Promise<unknown> {
    return this.request("run.cancel", { run });
  }

  /** Asks the backend for a test run's state as it stands. */
  readTest(run: string): Promise<TestReadResult> {
    return this.ask("test.read", { run });
  }

  /** Asks the backend for what one visit of a test run was given and did. */
  readVisit(run: string, visit: string): Promise<VisitDetail> {
    return this.ask("test.visit", { run, visit });
  }

  /** Asks the backend to cancel a test run. */
  cancelTest(run: string): Promise<unknown> {
    return this.request("test.cancel", { run });
  }

  /** Hands every test run change to the listener until the returned function is called. */
  onTestChanged(listener: TestChangedListener): () => void { return this.testListeners.subscribe(listener); }

  /** Hands every turn a test run's agent takes to the listener until the returned function is called. */
  onTestTurn(listener: TestTurnListener): () => void { return this.turnListeners.subscribe(listener); }

  /** Calls the listener each time the studio's greeting is accepted, a reconnect included, until the returned function is called. */
  onOpened(listener: () => void): () => void { return this.openedListeners.subscribe(listener); }

  /** Hands every run frame that arrives to the listener until the returned function is called. */
  onRunFrame(listener: RunFrameListener): () => void { return this.runListeners.subscribe(listener); }

  private change(part: Partial<StudioSnapshot>): void {
    this.current = { ...this.current, ...part };
    this.listeners.emit();
  }

  private open(): void {
    const address = this.addressOf();

    if (!address) {
      return this.change({ connection: { status: "closed", reason: `the socket address ${this.options.socket} is not a valid address`, retrying: false } });
    }

    this.change({ connection: { status: "connecting" } });
    const socket = new WebSocket(address);
    const attempt: Attempt = { opened: false, ended: false };

    // A failed handshake ends in `error` and `close` in a browser, and in `error` alone in Node.
    const end = () => {
      if (!attempt.ended) void this.dropped(socket, attempt);
      attempt.ended = true;
    };

    this.socket = socket;
    socket.onopen = () => (attempt.opened = true);
    socket.onmessage = (event) => this.receive(socket, event.data);
    socket.onerror = end;
    socket.onclose = end;
  }

  private addressOf(): string | undefined {
    const { socket, token } = this.options;

    if (!URL.canParse(socket) || !/^wss?:/.test(socket)) return undefined;
    const address = new URL(socket);

    address.pathname = "/";
    address.searchParams.set("token", token);

    return address.toString();
  }

  private receive(socket: WebSocket, raw: unknown): void {
    const frame = typeof raw === "string" ? readFrame(raw) : unreadableFrame("it was not text");

    if (frame.type === "unreadable collection") return this.unreadable(frame.problem);
    if (frame.type === "unreadable") return this.stop(socket, { status: "closed", reason: `the studio sent a frame this page cannot read: ${frame.problem}`, retrying: false });
    if (frame.type === "hello") return this.greeted(socket, frame.version);
    if (frame.type === "collection") return this.change({ collection: frame.collection, readError: null });
    this.answer(frame);
  }

  private greeted(socket: WebSocket, version: number): void {
    if (version !== PROTOCOL_VERSION) {
      return this.stop(socket, { status: "refused", reason: `the studio speaks protocol ${version} and this page speaks ${PROTOCOL_VERSION}` });
    }

    this.attempt = 0;
    this.change({ connection: { status: "open" } });
    this.openedListeners.emit();
    void this.readCollection();
  }

  private answer(frame: Exclude<ServerFrame, { type: "hello" | "collection" }>): void {
    if (frame.type === "test.changed") return this.testListeners.emit(frame);
    if (isRunFrame(frame)) return this.runListeners.emit(frame);
    if (frame.type === "test.turn") return this.turnListeners.emit(frame);
    if (frame.type === "experiment.progress") return this.progressListeners.emit(frame);
    if (frame.type === "experiment.cell") return this.cellListeners.emit(frame);
    this.reply(frame);
  }

  private reply(frame: Extract<ServerFrame, { type: "result" | "refused" }>): void {
    if (frame.type === "result") return this.settle(frame.id)?.resolve(frame.result);
    if (frame.id === undefined) return this.unreadable(frame.reason);
    this.settle(frame.id)?.reject(new Error(frame.reason));
  }

  private settle(id: string): Waiting | undefined {
    const waiting = this.waiting.get(id);

    this.waiting.delete(id);

    return waiting;
  }

  /** The collection could not be read, by the page's own request or by a re-read the backend pushed; what the page held is no longer the collection. */
  private unreadable(reason: string): void {
    this.change({ collection: null, readError: reason });
  }

  private async readCollection(): Promise<void> {
    const result = await this.request("collection.read").then(
      (held) => collectionViewSchema.safeParse(held),
      (reason: Error) => ({ success: false as const, error: reason }),
    );

    if (this.stopped) return;
    if (result.success) return this.change({ collection: result.data, readError: null });
    this.unreadable(result.error.message);
  }

  /** Ends this socket for a reason that retrying cannot fix. */
  private stop(socket: WebSocket, state: ConnectionState): void {
    this.stopped = true;
    socket.close();
    this.change({ connection: state });
  }

  private async dropped(socket: WebSocket, attempt: Attempt): Promise<void> {
    this.waiting.forEach(({ reject }) => reject(new Error("the connection closed")));
    this.waiting.clear();
    if (this.stopped || socket !== this.socket) return;
    if (!attempt.opened && (await this.answersPlainHttp())) return this.refuse(socket);
    this.retryLater(attempt.opened ? DROPPED : UNREACHABLE);
  }

  private refuse(socket: WebSocket): void {
    this.stop(socket, {
      status: "refused",
      reason: "the studio is running but refused the connection: the token in this address is not the running studio's, or this page's origin is not allowed. Open the address `floor-studio` printed this time: the one in use may be from an earlier run, since each start prints a new one.",
    });
  }

  private retryLater(reason: string): void {
    if (this.stopped) return;
    this.change({ connection: { status: "closed", reason, retrying: true } });
    this.retryTimer = setTimeout(() => this.open(), (this.options.retryDelay ?? backoff)(this.attempt++));
  }

  /** A browser says no more of a refused upgrade than that it failed. A server that answers a plain request is up, so a failed upgrade there is a refusal; one that does not is not running. */
  private async answersPlainHttp(): Promise<boolean> {
    const address = new URL(this.options.socket.replace(/^ws/, "http"));

    return fetch(address, { mode: "no-cors", signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) }).then(() => true, () => false);
  }
}
