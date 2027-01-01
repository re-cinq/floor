// One replay of starts: each goes through the start route or through a declared event on a floor of the replay's own, and what came of it is read off the answer and the store.
import type { Payload } from "@re-cinq/floor-assembly-lines";
import { call, type ReplayedFloor } from "../floor.js";
import { OPENED, declaredFor, earlierOf, followingLine, type Ask, type Door } from "./doors-lines.js";
import { doorFacts } from "./doors-facts.js";

const FIRST_REFUSAL = 300;

export type Asked = [Door, Ask];

export interface Refused {
  door: Door;
  ask: Ask;
  said: string;
}

interface Answered {
  refused?: string;
}

export class DoorsReplay {
  private waiting: Asked[];
  /** The runs that were open before the first start of the model. */
  readonly openBefore: string[] = [];
  readonly names = new Map<string, string>();
  readonly began: [string, Door, Ask][] = [];
  readonly latestAt = new Map<string, string>();
  readonly joined: Asked[] = [];
  readonly refused: Refused[] = [];

  private constructor(readonly floor: ReplayedFloor, asked: Asked[], readonly idle: string[]) {
    this.waiting = asked;
  }

  get pending(): Asked[] {
    return this.waiting;
  }

  static async open(floor: ReplayedFloor, asked: Asked[], idle: string[]): Promise<DoorsReplay> {
    const replay = new DoorsReplay(floor, asked, idle);

    await replay.defineStations();

    return replay;
  }

  /** A run that is open before any start of the model is made, on the ticket, with no repo. */
  async beginOpen(name: string): Promise<void> {
    const { line, start } = declaredFor("plain");

    await this.floor.definitions.put("line", "sample", line);
    const { run } = await this.floor.runs.start({ lineId: "sample", repo: null, startItems: start.startItems });

    this.names.set(run.id, name);
    this.openBefore.push(name);
    await this.floor.loop.pass();
  }

  /** A run of the watcher line that has walked to its exit, with the lines that start on its settling declared. */
  async beginSettled(name: string, lines: string[]): Promise<void> {
    await Promise.all(lines.map((line) => this.floor.definitions.put("line", line, followingLine())));
    const { run } = await this.floor.runs.start({ lineId: "watcher", repo: null, startItems: { about: { kind: "value", ref: "none", by: "start" } } });

    this.names.set(run.id, name);
    await this.floor.loop.pass();
    await this.succeed(name, "first");
    await this.succeed(name, "second");
  }

  async ask(door: Door, ask: Ask): Promise<void> {
    const { line, start } = declaredFor(ask);
    const earlier = await this.floor.definitions.put("line", "sample", earlierOf(line));
    const latest = await this.floor.definitions.put("line", "sample", line);
    const lineHash = { pinned: earlier.hash, strangeHash: "not-a-version" }[ask as string];
    const before = await this.runIds();
    const { refused } = door === "api" ? await this.throughRoute({ ...start, lineHash }) : await this.throughEvent(start.payload);
    const begun = (await this.runIds()).filter((id) => !before.includes(id));

    this.waiting = this.pending.filter(([from, what]) => from !== door || JSON.stringify(what) !== JSON.stringify(ask));
    this.latestAt.set(begun[0] ?? "", latest.hash);
    begun.forEach((id) => this.names.set(id, this.idle.shift() ?? "unexpected"));
    this.began.push(...begun.map((id): [string, Door, Ask] => [this.names.get(id)!, door, ask]));
    if (refused !== undefined) this.refused.push({ door, ask, said: refused });
    if (refused === undefined && begun.length === 0) this.joined.push([door, ask]);
  }

  /** A worker's success on the open visit of that node; the floor's loop runs on while the run is still open, so a settled run leaves its event queued. */
  private async succeed(name: string, nodeId: string): Promise<void> {
    const runId = this.idOf(name);
    const [run, visits] = await Promise.all([this.floor.runs.get(runId), this.floor.runs.visits(runId)]);
    const visit = visits.find((candidate) => candidate.nodeId === nodeId && candidate.report === null);

    if (run!.finishedAt || !visit) return;
    const produced: Record<string, string> = nodeId === "first" ? { draft: "text" } : {};

    await this.floor.runs.report(visit.id, { outcome: "success", produced });
    const after = await this.floor.runs.get(runId);

    if (!after!.finishedAt) await this.floor.loop.pass();
  }

  async cancel(name: string): Promise<void> {
    const runId = this.idOf(name);
    const run = await this.floor.runs.get(runId);

    if (!run!.finishedAt) await this.floor.runs.cancel(runId, "by hand");
  }

  /** The settled run's event is handled; with no run id left to give, nothing more is asked of the floor. */
  async handleSettling(): Promise<void> {
    if (this.idle.length === 0) return;
    const before = await this.runIds();

    await this.floor.loop.pass();
    const begun = (await this.runIds()).filter((id) => !before.includes(id));

    begun.forEach((id) => this.names.set(id, this.idle.shift() ?? "unexpected"));
  }

  read() {
    return doorFacts(this);
  }

  private idOf(name: string): string {
    return [...this.names].find(([, held]) => held === name)?.[0] ?? "";
  }

  private async runIds(): Promise<string[]> {
    const { items: listed } = await this.floor.runs.list({}, { limit: 10 });

    return listed.map((run) => run.id);
  }

  private async defineStations(): Promise<void> {
    const { definitions } = this.floor;

    await definitions.put("agent_definition", "drafter", { settings: { model: "claude-sonnet-5-6", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } });
    await definitions.put("station", "first", { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [{ name: "draft", kind: "value" }] });
    await definitions.put("station", "second", { kind: "service", outcomes: ["success", "failed"], needs: [{ name: "draft", kind: "value" }], produces: [] });
  }

  private async throughRoute({ repo, startItems, entry, lineHash }: { repo?: string; startItems: object; entry?: string; lineHash?: string }): Promise<Answered> {
    const { statusCode, result } = await call(this.floor, { method: "POST", url: "/assembly-lines/sample/start", payload: { repo, startItems, entry, lineHash } });

    await this.floor.loop.pass();

    return statusCode < FIRST_REFUSAL ? {} : { refused: `${statusCode} ${JSON.stringify(result)}` };
  }

  private async throughEvent(payload: Payload): Promise<Answered> {
    const { result } = await call(this.floor, { method: "POST", url: "/events", payload: { name: OPENED, payload } });

    await this.floor.loop.pass();
    const event = await this.floor.events.get((result as { id: string }).id);

    return event!.ackedAt !== null && event!.deadAt === null ? {} : { refused: event!.lastError ?? "not handled" };
  }
}
