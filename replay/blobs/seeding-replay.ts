// One replay of the starts of a line that ships files. A run is started through the route, or by an event when only an event fills its items. What began is read back from the run store, its bag included.
import { isDeepStrictEqual } from "node:util";
import type { Item, LineBody, StationBody } from "@floor/store";
import { HTTP_CREATED } from "../../apps/api/src/http-status.js";
import { BYTES, HASHES, TYPES, heldFacts, type BytesName, type ModelCaller } from "./facts.js";
import { serviceHeaders, type FloorBackend, type ReplayedFloor } from "./floor.js";

export type Named = [run: string, name: string];
export type Given = [run: string, name: string, kind: Item["kind"], source: string];
export type Upload = [ModelCaller, BytesName];

export interface Waiting {
  files: [line: string, name: string, hash: BytesName][];
  starts: [run: string, line: string][];
  gives: Given[];
  shas: Named[];
  fills: Named[];
  uploads: Upload[];
}

const HTTP_BAD_REQUEST = 400;
const NOW = new Date("2026-01-01T00:00:00Z");
const LINE = "guided";
const EVENT = "ticket.filed";
const SHA = "0123456789012345678901234567890123456789";
const NAMES: BytesName[] = ["guide", "report", "dump"];
const PAGE = { limit: 10 };
const REFUSAL = /file "(\w+)" names blob "([^"]+)", which does not exist/;
const STATION: StationBody = { kind: "service", outcomes: ["success"], needs: [], produces: [] };

export class SeedingReplay {
  private readonly began = new Map<string, string>();
  private readonly refused: Named[] = [];

  private constructor(
    private readonly floor: ReplayedFloor,
    private waiting: Waiting,
  ) {}

  static async open(backend: FloorBackend, waiting: Waiting): Promise<SeedingReplay> {
    const floor = await backend.empty(() => NOW, 1);

    const { definitions } = floor.deps;

    await definitions.put("station", "worker", STATION);
    await definitions.put("line", LINE, lineOf(waiting));

    return new SeedingReplay(floor, waiting);
  }

  async start(run: string): Promise<void> {
    if (!this.waiting.starts.some(([waits]) => waits === run)) return;

    if (byEvent(this.waiting)) return this.startByEvent(run);

    return this.startByCaller(run);
  }

  async upload(caller: ModelCaller, name: BytesName): Promise<void> {
    const headers = { ...serviceHeaders(), "content-type": TYPES.pdf! };
    const { statusCode } = await this.floor.server.inject({ method: "POST", url: "/blobs", headers, payload: BYTES[name] });

    if (statusCode !== HTTP_CREATED) return;
    this.waiting = { ...this.waiting, uploads: this.waiting.uploads.filter((upload) => !isDeepStrictEqual(upload, [caller, name])) };
  }

  async facts() {
    const { files, gives, shas, fills, starts, uploads } = this.waiting;
    const { items: runs } = await this.floor.deps.runs.list({}, PAGE);
    const bags = await Promise.all(runs.map(async (run) => ({ run: this.began.get(run.id) ?? "unexpected", bag: await this.floor.deps.runs.bag(run.id) })));
    const held = bags.flatMap(({ run, bag }) => Object.entries(bag).map(([name, entry]) => ({ run, name, entry })));

    return {
      ...(await heldFacts(this.floor.deps, NAMES)),
      lineFile: await this.shippedFiles(files),
      bagStartLeft: starts,
      bagStartGives: gives,
      bagCallerSha: shas,
      bagEventFills: fills,
      blobUploadLeft: uploads,
      bagStartBegan: bags.map(({ run }) => [run, LINE]),
      bagStartRefused: this.refused,
      startItem: held.map(({ run, name }) => [run, name]),
      bagItemIs: held.map(({ run, name, entry }) => [run, name, entry.kind, refSaid(entry), sourceSaid(entry.by)]),
      bagItemSha: held.filter(({ entry }) => entry.sha === SHA).map(({ run, name }) => [run, name]),
    };
  }

  private async startByCaller(run: string): Promise<void> {
    const given = this.waiting.gives.filter(([forRun]) => forRun === run).map(([, name, kind, source]) => [name, this.itemGiven(run, name, kind, source)]);
    const filled = this.waiting.fills.filter(([forRun]) => forRun === run).map(([, name]) => [name, { kind: "value", ref: "text", by: EVENT }]);
    const payload = { repo: "r", startItems: Object.fromEntries([...given, ...filled]) };
    const response = await this.floor.server.inject({ method: "POST", url: `/assembly-lines/${LINE}/start`, headers: serviceHeaders(), payload });
    const body = JSON.parse(response.payload) as { run?: { id: string }; detail?: string };

    if (response.statusCode === HTTP_CREATED) this.noteBegan(run, body.run!.id);
    if (response.statusCode === HTTP_BAD_REQUEST) this.noteRefused(run, body.detail!);
  }

  private async startByEvent(run: string): Promise<void> {
    const filled = Object.fromEntries(this.waiting.fills.map(([, name]) => [name, "text"]));

    try {
      const [started] = await this.floor.deps.outside.startLines({ name: EVENT, payload: { repo: "r", ...filled } });

      this.noteBegan(run, started!.run.id);
    } catch (error) {
      this.noteRefused(run, (error as Error).message);
    }
  }

  private noteBegan(run: string, runId: string): void {
    this.began.set(runId, run);
    this.drop(run);
  }

  /** A refusal counts only when it names a file of the line together with the hash the line gives it. */
  private noteRefused(run: string, detail: string): void {
    const [, name, hash] = REFUSAL.exec(detail) ?? [];

    if (!this.waiting.files.some(([, file, held]) => file === name && HASHES[held] === hash)) return;
    this.refused.push([run, name!]);
    this.drop(run);
  }

  private drop(run: string): void {
    this.waiting = { ...this.waiting, starts: this.waiting.starts.filter(([waits]) => waits !== run) };
  }

  private itemGiven(run: string, name: string, kind: Item["kind"], source: string): Item {
    const refs = { value: "text", file: HASHES.report, git: "branch" };
    const sent = this.waiting.shas.some((sha) => isDeepStrictEqual(sha, [run, name]));

    return { kind, ref: refs[kind], by: source === "event" ? EVENT : source, ...(sent ? { sha: SHA } : {}) };
  }

  private async shippedFiles(files: Waiting["files"]) {
    const line = await this.floor.deps.definitions.latest<LineBody>("line", LINE);

    return Object.entries(line!.body.files ?? {}).map(([name, hash]) => [LINE, name, files.find(([, , held]) => HASHES[held] === hash)?.[2] ?? hash]);
  }
}

/** An event carries no item of a caller's, so it starts a run only where no caller gives one. */
function byEvent({ gives, fills }: Waiting): boolean {
  return gives.length === 0 && fills.length > 0;
}

/** A line declares arguments only for what an event fills. */
function lineOf(waiting: Waiting): LineBody {
  const filled = byEvent(waiting) ? waiting.fills.map(([, name]) => name) : [];
  const args = Object.fromEntries(filled.map((name) => [name, { kind: "value" as const }]));
  const start = filled.length > 0 ? { on: [EVENT], args: Object.fromEntries(filled.map((name) => [name, `{${name}}`])) } : undefined;

  return {
    entry: "work",
    exit: "done",
    args,
    start,
    files: Object.fromEntries(waiting.files.map(([, name, hash]) => [name, HASHES[hash]])),
    nodes: [{ id: "work", station: "worker" }, { id: "done" }],
    edges: [{ from: "work", to: "done", on: "success" }],
  };
}

function refSaid({ kind, ref }: Item) {
  if (kind !== "file") return ref;

  return { blobRef: NAMES.find((name) => HASHES[name] === ref) ?? ref };
}

function sourceSaid(by: string): string {
  return by === EVENT ? "event" : by;
}
