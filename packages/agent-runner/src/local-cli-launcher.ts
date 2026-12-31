// Runs an agent station's CLI on the host and reports as the pod's supervisor does: each JSON line, then how it ended.
import { mkdir, readFile, readlink, stat, symlink, unlink, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { needPathOf, promptParameters, runParameters } from "@re-cinq/floor-assembly-lines";
import { createVisitClient, visitToken } from "@re-cinq/floor-client";
import type { FileNeed, GitNeed, NeedSpec, VisitBrief } from "@re-cinq/floor-contracts";
import type { AgentLauncher, EndedAgent } from "./agent-launcher.js";
import { agentCommand } from "./agent-command.js";
import { renderPrompt } from "./render-prompt.js";
import { runProcess, type ProcessEnding, type RunningProcess } from "./run-process.js";
import { vendorOf } from "./vendor.js";

export interface RunPicks {
  root: string;
  permission: "acceptEdits" | "bypass";
  gitAndGh: boolean;
  /** The local checkout of a repository; the launcher links it and never clones. */
  checkoutOf: (repoUrl: string) => string | undefined;
  /** The one visit of the run its owner answers itself, so no agent runs for it. */
  answeredHere?: { nodeId: string; iteration: number };
}

function isAnsweredHere({ answeredHere }: RunPicks, brief: VisitBrief): boolean {
  return answeredHere?.nodeId === brief.nodeId && answeredHere.iteration === brief.iteration;
}

export interface LocalCliLauncherOptions extends RunPicks {
  picksOfRun?: (runId: string) => RunPicks | undefined;
}

interface LifecycleEvent {
  kind: "lifecycle";
  phase: "agent";
  status: "succeeded" | "failed";
  exitCode?: number | null;
  reason?: string;
}

type AgentSettings = NonNullable<VisitBrief["settings"]>;
type VisitClient = ReturnType<typeof createVisitClient>;
type Poster = (event: object) => Promise<void>;

function endEvent(ending: ProcessEnding): LifecycleEvent {
  if (ending.error !== undefined) return { kind: "lifecycle", phase: "agent", status: "failed", reason: ending.error };
  const status = ending.exitCode === 0 ? "succeeded" : "failed";

  return { kind: "lifecycle", phase: "agent", status, exitCode: ending.exitCode };
}

// The floor refuses a record body above this size: MAX_RECORD_BODY_BYTES in @floor/store (not a dependency of this package).
const FLOOR_RECORD_CAP_BYTES = 65_536;

function promptEventOf(prompt: string): { kind: "prompt"; text: string; cut?: true } {
  const whole = { kind: "prompt" as const, text: prompt };
  if (jsonBytesOf(whole) <= FLOOR_RECORD_CAP_BYTES) return whole;

  const chars = Array.from(prompt);
  const prefixOf = (length: number): string => chars.slice(0, length).join("");
  let low = 0;
  let high = chars.length;

  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const fits = jsonBytesOf({ ...whole, text: prefixOf(middle), cut: true }) <= FLOOR_RECORD_CAP_BYTES;

    low = fits ? middle : low;
    high = fits ? high : middle - 1;
  }

  return { ...whole, text: prefixOf(low), cut: true };
}

function jsonBytesOf(body: object): number {
  return Buffer.byteLength(JSON.stringify(body));
}

/** What one CLI run is given: its argv, and the prompt it reads on stdin. */
interface Invocation {
  command: string[];
  prompt: string;
}

function invocationFor(brief: VisitBrief, settings: AgentSettings, options: RunPicks, folder: string): Invocation {
  const parameters = { ...runParameters(brief), ...promptParameters(brief.needs, brief.produces, folder) };
  const prompt = renderPrompt(settings.prompt, parameters);

  const writableFolders = checkoutsOfGitNeeds(brief.needs, options.checkoutOf);

  return { prompt, command: agentCommand({ vendor: vendorOf(settings.model ?? ""), settings, permission: options.permission, gitAndGh: options.gitAndGh, writableFolders }) };
}

function checkoutsOfGitNeeds(needs: NeedSpec[], checkoutOf: LocalCliLauncherOptions["checkoutOf"]): string[] {
  const gitNeeds = needs.filter((need): need is GitNeed => need.kind === "git");

  return gitNeeds.flatMap((need) => checkoutOf(need.repoUrl) ?? []);
}

/** Posts one at a time in the order given, and drops what is still queued once the visit is aborted. */
function orderedPoster(visit: VisitClient, isAborted: () => boolean): Poster {
  let posting: Promise<unknown> = Promise.resolve();

  return (event) => {
    const posted = posting.then(() => (isAborted() ? undefined : visit.sink(event)));
    posting = posted.catch(() => undefined);

    return posted;
  };
}

/** Prepares every need in brief order; gives the reason the init failed, or nothing when all are ready. */
async function prepareNeeds(visit: VisitClient, brief: VisitBrief, folder: string, checkoutOf: LocalCliLauncherOptions["checkoutOf"]): Promise<string | undefined> {
  for (const need of brief.needs) {
    const failure = need.kind === "file" ? await downloadFileNeed(visit, need, folder) : need.kind === "git" ? await linkGitNeed(need, folder, checkoutOf) : undefined;
    if (failure !== undefined) return failure;
  }

  return undefined;
}

async function downloadFileNeed(visit: VisitClient, need: FileNeed, folder: string): Promise<string | undefined> {
  const target = fileIn(folder, need);
  if (!target) return outsideFolderReason(need);
  const blob = await visit.readBlob(need.url).catch(() => null);
  if (!blob) return `could not fetch file need ${need.name}`;
  const isWritten = await placeAt(target, () => writeFile(target, blob.bytes));

  return isWritten ? undefined : `could not write file need ${need.name}`;
}

async function linkGitNeed(need: GitNeed, folder: string, checkoutOf: LocalCliLauncherOptions["checkoutOf"]): Promise<string | undefined> {
  const checkout = checkoutOf(need.repoUrl);
  if (!checkout) return `git need ${need.name} has no local checkout for ${need.repoUrl}`;
  const isFolder = await stat(checkout).then((entry) => entry.isDirectory(), () => false);
  if (!isFolder) return `git need ${need.name}: local checkout ${checkout} is not a folder`;
  const target = fileIn(folder, need);
  if (!target) return outsideFolderReason(need);
  const isLinked = await placeAt(target, () => relink(checkout, target));

  return isLinked ? undefined : `could not link git need ${need.name}`;
}

/** Replaces the link an earlier command of the visit left; anything else at the target stays and fails the link. */
async function relink(checkout: string, target: string): Promise<void> {
  await readlink(target).then(() => unlink(target), () => undefined);
  await symlink(checkout, target, "dir");
}

function outsideFolderReason(need: FileNeed | GitNeed): string {
  return `${need.kind} need ${need.name} is outside the visit folder`;
}

/** Makes the target's parent folders, then places it; says whether that worked. */
async function placeAt(target: string, place: () => Promise<unknown>): Promise<boolean> {
  return mkdir(dirname(target), { recursive: true }).then(place).then(() => true, () => false);
}

async function postProducedFiles(visit: VisitClient, post: Poster, brief: VisitBrief, folder: string): Promise<void> {
  for (const produce of brief.produces) await postProducedFile(visit, post, produce, folder);
}

async function postProducedFile(visit: VisitClient, post: Poster, produce: VisitBrief["produces"][number], folder: string): Promise<void> {
  if (produce.kind !== "file" || produce.from === "output") return;
  const source = fileIn(folder, produce);
  const bytes = source ? await readFile(source).catch(() => null) : null;
  const stored = bytes ? await visit.storeBlob(bytes).catch(() => null) : null;
  if (!stored) return;
  await post(producedFileEvent(produce.name, stored.hash)).catch(() => undefined);
}

/** One rule for where a file need or produce lives: its declared path, or its name, under the visit's folder; a path that leaves the folder gives nothing. */
function fileIn(folder: string, file: Pick<NeedSpec, "name" | "path">): string | undefined {
  const target = join(folder, needPathOf(file));
  const isOutside = `${relative(folder, target)}${sep}`.startsWith(`..${sep}`);

  return isOutside ? undefined : target;
}

function initFailedEvent(reason: string): object {
  return { kind: "lifecycle", phase: "init", status: "failed", reason };
}

function producedFileEvent(produceName: string, blobHash: string): object {
  return { kind: "file", event: `produced.${produceName}`, uploaded: true, sha256: blobHash.replace("sha256-", "") };
}

function parseJson(text: string): object | undefined {
  try {
    return JSON.parse(text) as object;
  } catch {
    return undefined;
  }
}

interface EndedVisit {
  visitId: string;
  brief: VisitBrief;
  visit: VisitClient;
  post: Poster;
  folder: string;
}

interface RunningAgent {
  cli: RunningProcess;
  finished: Promise<void>;
}

export const LOCAL_CLI_LAUNCHER_NAME = "on this machine";

export class LocalCliLauncher implements AgentLauncher {
  readonly name = LOCAL_CLI_LAUNCHER_NAME;
  private readonly running = new Map<string, RunningAgent>();
  /** The preparation of each visit being prepared or run, held until its end event is posted: a visit has one command. */
  private readonly launched = new Map<string, Promise<void>>();
  private readonly aborted = new Set<string>();
  private readonly unreported = new Map<string, EndedAgent>();

  constructor(private readonly options: LocalCliLauncherOptions) {}

  async launch(visitId: string, brief: VisitBrief): Promise<void> {
    const picks = this.options.picksOfRun?.(brief.runId) ?? this.options;
    if (isAnsweredHere(picks, brief)) return;
    const { settings } = brief;
    if (!settings) throw new Error(`visit ${visitId} has no agent settings`);
    const folder = join(picks.root, visitId);
    const invocation = invocationFor(brief, settings, picks, folder);
    const preparation = this.launched.get(visitId) ?? this.prepareOnce(invocation, { visitId, brief, folder }, picks);

    this.launched.set(visitId, preparation);
    await preparation;
  }

  private prepareOnce(invocation: Invocation, visit: Pick<EndedVisit, "visitId" | "brief" | "folder">, picks: RunPicks): Promise<void> {
    return this.prepare(invocation, visit, picks).finally(() => {
      if (!this.running.has(visit.visitId)) this.release(visit.visitId);
    });
  }

  private async prepare(invocation: Invocation, { visitId, brief, folder }: Pick<EndedVisit, "visitId" | "brief" | "folder">, picks: RunPicks): Promise<void> {
    await mkdir(folder, { recursive: true });
    const visit = createVisitClient({ url: brief.floorBaseUrl, token: visitToken(brief.token), visitId });
    const post = orderedPoster(visit, () => this.aborted.has(visitId));
    const initFailure = await prepareNeeds(visit, brief, folder, picks.checkoutOf);

    if (initFailure !== undefined) {
      return post(initFailedEvent(initFailure));
    }

    if (this.aborted.has(visitId)) return;

    void post(promptEventOf(invocation.prompt));
    this.start(invocation, { visitId, brief, visit, post, folder });
  }

  private start({ command, prompt }: Invocation, ended: EndedVisit): void {
    const { visitId, post, folder } = ended;
    const cli = runProcess({ command, folder, input: prompt }, ({ stream, text }) => {
      const event = stream === "stdout" ? parseJson(text) : undefined;
      if (event) void post(event);
    });
    const finished = cli.done.then((ending) => this.reportEnd(ended, ending));
    this.running.set(visitId, { cli, finished });
  }

  async stop(): Promise<void> {
    const agents = [...this.running];
    await Promise.all(agents.map(([visitId]) => this.abort(visitId)));
    await Promise.all(agents.map(([, { finished }]) => finished));
  }

  async abort(visitId: string): Promise<void> {
    if (this.launched.has(visitId)) this.aborted.add(visitId);
    this.unreported.delete(visitId);
    this.running.get(visitId)?.cli.cancel();
  }

  async ended(): Promise<EndedAgent[]> {
    return [...this.unreported.values()];
  }

  private async reportEnd({ visitId, brief, visit, post, folder }: EndedVisit, ending: ProcessEnding): Promise<void> {
    await postProducedFiles(visit, post, brief, folder);
    await post(endEvent(ending)).catch(() => {
      if (this.aborted.has(visitId)) return;
      const phase = ending.exitCode === 0 ? "Succeeded" : "Failed";
      this.unreported.set(visitId, { visitId, phase, token: () => Promise.resolve(brief.token) });
    });
    this.running.delete(visitId);
    this.release(visitId);
  }

  private release(visitId: string): void {
    this.launched.delete(visitId);
    this.aborted.delete(visitId);
  }
}
