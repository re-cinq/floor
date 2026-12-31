// One replay of the blob routes: two open visits with tokens of their own, and the uploads, file events and reads still to make. Each step makes one call and records its own outcome only when the floor answered it so.
import { isDeepStrictEqual } from "node:util";
import { wasGivenBlob } from "@re-cinq/floor-assembly-lines";
import { BYTES, HASHES, TYPES, heldFacts, type BytesName, type ModelCaller, type ModelRun, type ModelVisit } from "./facts.js";
import { HTTP_CREATED, HTTP_OK } from "../../apps/api/src/http-status.js";
import { serviceHeaders, visitHeaders, type FloorBackend, type ReplayedFloor } from "./floor.js";
import { openVisits } from "./visits.js";

export interface Left {
  uploads: [ModelCaller, BytesName][];
  reads: [ModelCaller, BytesName][];
  names: [ModelVisit, BytesName][];
}

const NOW = new Date("2026-01-01T00:00:00Z");
const RUNS: ModelRun[] = ["one", "two"];
const NAMES: BytesName[] = ["guide", "report", "dump"];
const NOTED_UPLOADS = 10;
const TOO_LARGE = 413;

const visitOf = (run: ModelRun): ModelVisit => ({ stationRun: [run, "scribe", 1] });

export class StoreReplay {
  private readonly outcomes = { blobUploadRefused: [] as unknown[], blobReadBy: [] as unknown[], blobReadRefused: [] as unknown[], blobReadMissed: [] as unknown[] };
  /** A fact no start of the model can reach, so it is read back only when the floor made it. */
  private readonly ownRefused: unknown[] = [];

  private constructor(
    private readonly floor: ReplayedFloor,
    private readonly visits: Record<ModelRun, string>,
    private left: Left,
  ) {}

  static async open(backend: FloorBackend, left: Left, given: [ModelVisit, BytesName][]): Promise<StoreReplay> {
    const floor = await backend.empty(() => NOW, 1);
    const needs = (run: ModelRun) => given.filter(([visit]) => visit.stationRun[0] === run).map(([, name]) => ({ name, ref: HASHES[name] }));

    return new StoreReplay(floor, await openVisits(floor.deps, { one: needs("one"), two: needs("two") }), left);
  }

  async upload(caller: ModelCaller, name: BytesName): Promise<void> {
    if (!this.takes("uploads", [caller, name])) return;
    const contentType = TYPES[caller === "service" ? "pdf" : "text"]!;
    const { statusCode } = await this.floor.server.inject({ method: "POST", url: "/blobs", headers: { ...this.headersOf(caller), "content-type": contentType }, payload: BYTES[name] });

    if (statusCode === TOO_LARGE) this.outcomes.blobUploadRefused.push([caller, name]);
    if (statusCode === HTTP_CREATED || statusCode === TOO_LARGE) this.drop("uploads", [caller, name]);
  }

  async name(visit: ModelVisit, name: BytesName): Promise<void> {
    if (!this.takes("names", [visit, name])) return;
    const visitId = this.visits[visit.stationRun[0]];
    const event = { kind: "file", event: "produced.note", path: "/w/note.md", uploaded: true, sha256: HASHES[name].slice("sha256-".length) };

    await this.floor.server.inject({ method: "POST", url: `/station-runs/${visitId}/sink`, headers: visitHeaders(visitId), payload: { source: { agent: "a" }, event } });
    if ((await this.recorded(visit.stationRun[0])).includes(name)) this.drop("names", [visit, name]);
  }

  async read(caller: ModelCaller, name: BytesName): Promise<void> {
    if (!this.takes("reads", [caller, name]) || !(await this.answered(caller, name))) return;
    this.outcomes.blobReadBy.push([caller, name]);
    this.drop("reads", [caller, name]);
  }

  async readRefused(visit: ModelVisit, name: BytesName): Promise<void> {
    const caller: ModelCaller = { blobVisitToken: visit };

    if (!this.takes("reads", [caller, name]) || (await this.answered(caller, name)) || (await this.coveredUnheld(caller, name))) return;
    this.outcomes.blobReadRefused.push([caller, name]);
    if (await this.floor.deps.blobs.wasUploadedBy(this.visits[visit.stationRun[0]], HASHES[name])) this.ownRefused.push([visit, name]);
    this.drop("reads", [caller, name]);
  }

  async readMissed(caller: ModelCaller, name: BytesName): Promise<void> {
    if (!this.takes("reads", [caller, name]) || (await this.answered(caller, name)) || !(await this.coveredUnheld(caller, name))) return;
    this.outcomes.blobReadMissed.push([caller, name]);
    this.drop("reads", [caller, name]);
  }

  async facts() {
    const held = await heldFacts(this.floor.deps, NAMES);
    const perRun = await Promise.all(RUNS.map((run) => this.visitFacts(run)));

    return {
      ...held,
      ...this.outcomes,
      ...(this.ownRefused.length > 0 ? { blobOwnRefused: this.ownRefused } : {}),
      blobUploadLeft: this.left.uploads,
      blobReadLeft: this.left.reads,
      blobNameLeft: this.left.names,
      blobGivenTo: perRun.flatMap(({ given }) => given),
      blobUploadedBy: perRun.flatMap(({ uploaded }) => uploaded),
      blobRecorded: perRun.flatMap(({ recorded }) => recorded),
    };
  }

  private async visitFacts(run: ModelRun) {
    const { deps } = this.floor;
    const visitId = this.visits[run];
    const brief = await deps.briefs.briefFor(visitId, deps.config.baseUrl);
    const uploaded = await Promise.all(NAMES.map(async (name) => ((await deps.blobs.wasUploadedBy(visitId, HASHES[name])) ? [name] : [])));
    const ofVisit = (names: BytesName[]) => names.map((name) => [visitOf(run), name]);

    return {
      given: ofVisit(NAMES.filter((name) => wasGivenBlob(HASHES[name], brief?.needs ?? []))),
      uploaded: ofVisit(uploaded.flat()),
      recorded: ofVisit(await this.recorded(run)),
    };
  }

  private async recorded(run: ModelRun): Promise<BytesName[]> {
    const produced = await this.floor.deps.records.list(this.visits[run], "produced", { limit: NOTED_UPLOADS });
    const refs = produced.items.map(({ body }) => (body as { ref: string }).ref);

    return NAMES.filter((name) => refs.includes(HASHES[name]));
  }

  private headersOf(caller: ModelCaller): Record<string, string> {
    if (caller === "service") return serviceHeaders();
    const [run] = caller.blobVisitToken.stationRun;

    return visitHeaders(this.visits[run]);
  }

  private get(caller: ModelCaller, name: BytesName) {
    return this.floor.server.inject({ method: "GET", url: `/blobs/${HASHES[name]}`, headers: this.headersOf(caller) });
  }

  /** The route answered the bytes and the content type the blob keeps. */
  private async answered(caller: ModelCaller, name: BytesName): Promise<boolean> {
    const response = await this.get(caller, name);

    if (response.statusCode !== HTTP_OK) return false;
    const kept = await this.floor.deps.blobs.get(HASHES[name]);

    return response.rawPayload.equals(BYTES[name]) && String(response.headers["content-type"]).startsWith(kept!.contentType!);
  }

  /** A 404 does not say why. For a hash the store holds nothing under, the service stores it, the route is asked again and the blob is taken out: a 200 says the token covers the hash. */
  private async coveredUnheld(caller: ModelCaller, name: BytesName): Promise<boolean> {
    if (await this.floor.deps.blobs.get(HASHES[name])) return false;
    await this.floor.deps.blobs.put(BYTES[name]);
    const { statusCode } = await this.get(caller, name);

    await this.floor.forget(HASHES[name]);

    return statusCode === HTTP_OK;
  }

  private takes(kind: keyof Left, call: unknown[]): boolean {
    return this.left[kind].some((waiting) => isDeepStrictEqual(waiting, call));
  }

  private drop(kind: keyof Left, call: unknown[]): void {
    this.left = { ...this.left, [kind]: this.left[kind].filter((waiting) => !isDeepStrictEqual(waiting, call)) };
  }
}
