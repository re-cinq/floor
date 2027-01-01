// The sink (docs/assembly_run_storage.md, "The agent kind runs on the ai-agent-subsystem"): each event the pod's supervisor posts becomes a record, and the one that ends the visit becomes its report.
import { enumValueRefusalOf, readAgentVerdict, reportKey, requiredVerdict, type AgentVerdict } from "@re-cinq/floor-assembly-lines";
import { enforce, type DefinitionRow, type RecordKind, type Report, type StationBody, type Visit } from "@floor/store";
import type { Deps } from "../deps.js";
import { STUBS, staysInRecord, type NotedKind } from "./oversized-record.js";
import { pricedBy } from "./pricing.js";
import { peel, podOf, readSinkEvent, spokenIn, startsFallback, type SinkEvent } from "./sink-event.js";

const MAX_ERROR_CHARS = 300;
const MAX_NOTES = 200;
const MS_PER_MINUTE = 60_000;

type SinkDeps = Pick<Deps, "runs" | "records" | "blobs" | "events" | "definitions" | "now">;
type Ended = Extract<SinkEvent, { kind: "ended" }>;

interface ResultNote {
  text: string;
  failed: boolean;
}

interface FirstRun {
  exitCode?: number;
  pod?: string;
}

export class Sink {
  constructor(private readonly deps: SinkDeps) {}

  async take(visitId: string, body: unknown): Promise<SinkEvent> {
    const visit = await this.deps.runs.visit(visitId);

    enforce(visit, `no visit "${visitId}"`);
    enforce(!visit.report, `visit "${visitId}" is already done`);
    const event = readSinkEvent(body);

    await this.note(visit, event, peel(body));
    if (event.kind === "ended") await this.endOrFallBack(visit, event, podOf(body));

    return event;
  }

  // The subsystem restarts the agent once on its fallback model; the second run gets a fresh deadline in kube, so the visit's moves too.
  private async endOrFallBack(visit: Visit, ended: Ended, pod: string | undefined): Promise<void> {
    const settings = visit.agentSettings;

    if (!settings?.modelFallback) return this.postReport(visit, ended);
    const fallback = await this.deps.records.latest(visit.id, "fallback");

    if (isRepeat(fallback, pod)) return;
    if (fallback || !startsFallback(settings, ended)) return this.postReport(visit, ended);
    await this.fallBack(visit.id, settings, { exitCode: ended.exitCode, pod });
  }

  private async fallBack(visitId: string, settings: NonNullable<Visit["agentSettings"]>, first: FirstRun): Promise<void> {
    const { exitCode, pod } = first;

    // The deadline first: with the record in place, a retry of this end is a repeat and moves nothing.
    await this.deps.runs.extendDeadline(visitId, new Date(this.deps.now().getTime() + settings.timeoutMinutes * MS_PER_MINUTE));
    await this.append(visitId, "fallback", { model: settings.model, fallback: settings.modelFallback, exitCode, ...(pod && { pod }) });
  }

  private async note(visit: Visit, event: SinkEvent, payload: unknown): Promise<void> {
    const kind = recordKindOf(event);
    const noted = noteOf(await this.ranWith(visit, event), event, payload);

    await this.append(visit.id, kind, await this.recordBodyOf(kind, noted));
    if (event.kind !== "file" || !event.ref) return;

    if (await this.deps.blobs.get(event.ref)) await this.append(visit.id, "produced", { name: event.name, ref: event.ref });
  }

  // A result after the fallback record came from the fallback run, so a count that names no model is the fallback model's.
  private async ranWith(visit: Visit, event: SinkEvent): Promise<Visit["agentSettings"]> {
    const settings = visit.agentSettings;
    const fellBack = event.kind === "result" && settings?.modelFallback && (await this.deps.records.latest(visit.id, "fallback"));

    return fellBack ? { ...settings, model: settings.modelFallback } : settings;
  }

  private async append(visitId: string, kind: RecordKind, body: unknown): Promise<void> {
    await this.deps.records.append(visitId, [{ kind, body, occurredAt: this.deps.now() }]);
  }

  private async recordBodyOf(kind: NotedKind, body: unknown): Promise<unknown> {
    if (staysInRecord(body)) return body;
    const stored = await this.deps.blobs.put(Buffer.from(JSON.stringify(body)), "application/json");

    return STUBS[kind](body, stored.hash);
  }

  private async wholeBody(visitId: string, body: unknown): Promise<unknown> {
    const storedRef = (body as { storedRef?: string } | null)?.storedRef;

    if (!storedRef) return body;
    const blob = await this.deps.blobs.get(storedRef);

    enforce(blob, `visit "${visitId}" has a record whose blob "${storedRef}" is gone`);

    return JSON.parse(String(blob.bytes));
  }

  // Deduplicated on the visit: the supervisor retries a post it thinks was lost, and a visit reports once.
  private async postReport(visit: Visit, ended: Ended): Promise<void> {
    const report = await this.reportOf(visit, ended);

    await this.deps.events.enqueue({
      name: "station_run.reported",
      payload: { visitId: visit.id, report },
      dedupeKey: reportKey(visit.id),
      runId: visit.runId,
    });
  }

  private async reportOf(visit: Visit, ended: Ended): Promise<Report> {
    const result = await this.resultOf(visit.id);
    const failed = ended.failed || Boolean(result?.failed);
    const report = failed ? { outcome: "failed", error: failureOf(ended, result) } : await this.verdictOf(visit, result?.text ?? "");

    return withSession(report, await this.sessionOf(visit.id));
  }

  private async verdictOf(visit: Visit, said: string): Promise<Report> {
    const station = await this.deps.definitions.byHashOnly<StationBody>("station", visit.stationHash ?? "");

    enforce(station, `visit "${visit.id}" has no station to read outcomes from`);
    const verdict = readAgentVerdict(said, station.body.outcomes);
    const produced = { ...declaredValues(station.body, verdict.produced), ...(await this.allFilesOf(visit.id, station.body, said)) };
    const refusal = refusalOf(station, verdict, produced);

    if (refusal) return { outcome: "failed", error: refusal };
    const required = requiredVerdict(verdict, station.body);

    if (required !== verdict) return { outcome: required.outcome, error: required.error };

    return { outcome: verdict.outcome, produced, error: verdict.error };
  }

  private async allFilesOf(visitId: string, station: StationBody, said: string): Promise<Record<string, string>> {
    const uploaded = await this.filesOf(visitId, station);
    const spoken = await this.outputsOf(station, said);

    return { ...uploaded, ...spoken };
  }

  private async resultOf(visitId: string): Promise<ResultNote | null> {
    const latest = await this.deps.records.latest(visitId, "llm_call");

    if (!latest) return null;
    const note = (await this.wholeBody(visitId, latest.body)) as ResultNote;

    return note.text ? note : { ...note, text: spokenIn(await this.turnsOf(visitId)) };
  }

  // Every turn the visit recorded, a page after a page: how many there are is known only when one comes back short.
  private async turnsOf(visitId: string, after = 0): Promise<unknown[]> {
    const page = await this.deps.records.list(visitId, "turn", { limit: MAX_NOTES, after });
    const turns = await Promise.all(page.items.map(({ body }) => ((body as { spoken?: boolean } | null)?.spoken ? this.wholeBody(visitId, body) : body)));

    return page.nextCursor === null ? turns : [...turns, ...(await this.turnsOf(visitId, page.nextCursor))];
  }

  private async sessionOf(visitId: string): Promise<string | undefined> {
    const latest = await this.deps.records.latest(visitId, "session");

    return latest ? (latest.body as { ref: string }).ref : undefined;
  }

  // What the agent said last, stored whole under each name the station declares as `from: output`.
  private async outputsOf(station: StationBody, text: string): Promise<Record<string, string>> {
    const declared = station.produces.filter((produce) => produce.from === "output");

    if (declared.length === 0) return {};
    const stored = await this.deps.blobs.put(Buffer.from(text), "text/plain; charset=utf-8");

    return Object.fromEntries(declared.map((produce) => [produce.name, stored.hash]));
  }

  // Only what the station declares as a file it produces; a later upload under the same name wins.
  private async filesOf(visitId: string, station: StationBody): Promise<Record<string, string>> {
    const page = await this.deps.records.list(visitId, "produced", { limit: MAX_NOTES });
    const notes = page.items.map((record) => record.body as { name: string; ref: string });
    const declared = notes.filter((note) => declares(station, note.name, "file"));

    return Object.fromEntries(declared.map((note) => [note.name, note.ref]));
  }
}

// The same pod again is its first end posted twice, while the fallback run is still going.
function isRepeat(fallback: { body: unknown } | null, pod: string | undefined): boolean {
  return Boolean(pod) && (fallback?.body as FirstRun | undefined)?.pod === pod;
}

function recordKindOf(event: SinkEvent): NotedKind {
  if (event.kind === "turn") return "turn";

  return event.kind === "result" ? "llm_call" : "log";
}

// The result line is kept whole for the record and summarised for the report that will be read from it. Its cost is what the agent said, or what its counts come to at the prices the visit's agent definition stated.
function noteOf(settings: Visit["agentSettings"], event: SinkEvent, payload: unknown): unknown {
  return event.kind === "result" ? { text: event.text, failed: event.failed, ...event.cost, ...pricedBy(settings, event.cost) } : payload;
}

function declaredValues(station: StationBody, said: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(said).filter(([name]) => declares(station, name, "value")));
}

// What fails the visit before its verdict is read, in order of precedence: a value that is not text, a value outside its enum, files never written.
function refusalOf(station: DefinitionRow<StationBody>, verdict: AgentVerdict, produced: Record<string, string>): string | undefined {
  const unproduced = verdict.spoke === "marker" || verdict.error ? [] : missingFiles(station.body, produced);

  return nonTextError(station.body, verdict.nonText) ?? enumValueRefusalOf(station.id, station.body, produced) ?? (unproduced.length > 0 ? silentFailure(unproduced) : undefined);
}

function nonTextError(station: StationBody, nonText: Record<string, unknown> = {}): string | undefined {
  const declared = Object.entries(nonText).find(([name]) => declares(station, name, "value"));

  return declared && `produced ${declared[0]} is ${JSON.stringify(declared[1])}, not text`.slice(0, MAX_ERROR_CHARS);
}

function declares(station: StationBody, name: string, kind: "value" | "file"): boolean {
  return station.produces.some((produce) => produce.name === name && produce.kind === kind);
}

// A pod that printed no marker and wrote none of the files it was to produce died before its work, whatever its exit code said: read as success, the next node would fail on a need nobody could fill.
function missingFiles(station: StationBody, produced: Record<string, string>): string[] {
  const unwritten = station.produces.filter((produce) => produce.kind === "file" && produce.from !== "output" && !Object.hasOwn(produced, produce.name));

  return unwritten.map((produce) => (produce.path ? `${produce.name} (${produce.path})` : produce.name));
}

function silentFailure(unproduced: string[]): string {
  return `the agent ended without a LORE_NODE_RESULT line and without producing ${unproduced.join(", ")}`.slice(0, MAX_ERROR_CHARS);
}

// The agent's own last words first; the supervisor's reason only when it never spoke.
function failureOf(ended: Ended, result: ResultNote | null): string {
  const spoken = result?.failed ? result.text : "";

  return (spoken || ended.error || "the agent failed").slice(0, MAX_ERROR_CHARS);
}

function withSession(report: Report, sessionRef: string | undefined): Report {
  const defined = Object.entries({ ...report, sessionRef }).filter(([, value]) => value !== undefined);

  return Object.fromEntries(defined) as unknown as Report;
}
